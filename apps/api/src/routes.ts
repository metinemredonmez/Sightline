import type { FastifyInstance, FastifyRequest } from 'fastify';
import { z } from 'zod';
import { requireActor, revokeUserSessions } from './auth.ts';
import type { Config } from './config.ts';
import type { Db } from './db/index.ts';
import { parseSpec } from './domain/catalog.ts';
import { audit, auditHash, hasRole, isBroadReader, ROLE_LABELS, type Actor, type Ctx } from './domain/context.ts';
import * as engine from './domain/engine.ts';
import * as views from './domain/views.ts';
import { AppError, bad, conflict, forbidden, id, notFound, sha256, token } from './lib/util.ts';

const num = z.coerce.number().int().positive();

export function routes(app: FastifyInstance, db: Db, cfg: Config) {
  const ctx = (req: FastifyRequest): Ctx => ({ db, actor: requireActor(req), now: new Date(), requestId: req.id, ip: req.clientIp });
  const admin = (req: FastifyRequest) => {
    const c = ctx(req);
    if (!hasRole(c.actor, 'admin')) throw forbidden('Yönetim paneli yalnız platform yöneticileri içindir.');
    // AUT-01: yönetici işlemleri tamamlanmış MFA ister (üretimde zorunlu).
    if (cfg.REQUIRE_ADMIN_MFA && !c.actor.mfa) throw new AppError(403, 'mfa_enrollment_required', 'Yönetim işlemleri için iki adımlı doğrulamayı açın.');
    return c;
  };
  const ai = async <T>(path: string, body: unknown): Promise<T | null> => {
    try {
      const r = await fetch(cfg.AI_SERVICE_URL + path, {
        method: 'POST',
        headers: { 'content-type': 'application/json', authorization: `Bearer ${cfg.aiToken}` },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(15_000),
      });
      return r.ok ? ((await r.json()) as T) : null;
    } catch {
      return null;
    }
  };

  app.get('/health', async () => ({ ok: true }));

  // ---- genel bakış --------------------------------------------------------------------------
  app.get('/home', async (req) => views.home(ctx(req)));
  app.get('/notifications', async (req) => views.notifications(ctx(req)));
  app.get('/counts', async (req) => views.counts(ctx(req)));

  // ---- katalog ve portal --------------------------------------------------------------------
  app.get('/catalog', async (req) => {
    const c = ctx(req);
    const rows = await db.query<{ key: string; name: string; family: string; description: string; icon: string | null; spec: { hidden?: boolean; approvals: unknown[]; plan: unknown[] }; product: string | null; team: string | null }>(
      `select r.key, r.name, r.family, r.description, r.icon, r.spec, p.name as product, t.name as team from request_types r
       left join products p on p.id = r.product_id left join teams t on t.id = r.owner_team_id where r.org_id = $1 and r.active order by r.family, r.name`,
      [c.actor.orgId],
    );
    return rows.filter((r) => !r.spec.hidden).map(({ spec, ...r }) => ({ ...r, approvals: spec.approvals.length, steps: spec.plan.length }));
  });
  app.get('/catalog/:key', async (req) => {
    const c = ctx(req);
    const key = z.string().max(80).parse((req.params as { key: string }).key);
    const [r] = await db.query<{ key: string; name: string; family: string; description: string; spec: unknown; version: number }>(
      'select key, name, family, description, spec, version from request_types where org_id = $1 and key = $2 and active',
      [c.actor.orgId, key],
    );
    if (!r) throw notFound('Katalog kalemi bulunamadı.');
    const spec = parseSpec(r.spec);
    if (spec.hidden) throw notFound('Katalog kalemi bulunamadı.');
    return { ...r, spec: { fields: spec.fields, approvals: spec.approvals.map((a) => ({ label: a.label, when: a.when ?? null })), plan: spec.plan.map((p) => ({ title: p.title, team: p.team, when: p.when ?? null })), controls: spec.controls.map((x) => x.label), sla: spec.sla } };
  });
  app.get('/users', async (req) => {
    const c = ctx(req);
    const q = z.object({ q: z.string().max(60).optional() }).parse(req.query).q ?? '';
    return db.query('select id, name, title, department from users where org_id = $1 and active and not is_service and name ilike $2 order by name limit 50', [c.actor.orgId, `%${q}%`]);
  });

  /** Portalda serbest metinden katalog önerisi. AI yalnız önerir; seçimi kullanıcı yapar. */
  app.post('/ai/triage', async (req) => {
    const c = ctx(req);
    const text = z.object({ text: z.string().min(3).max(2000) }).parse(req.body).text;
    const types = await db.query<{ key: string; name: string; family: string; description: string; keywords: string[]; spec: { hidden?: boolean } }>(
      'select key, name, family, description, keywords, spec from request_types where org_id = $1 and active',
      [c.actor.orgId],
    );
    const catalog = types.filter((t) => !t.spec.hidden).map(({ spec: _s, ...t }) => t);
    const res = await ai<{ suggestions: { key: string; score: number; reason: string }[]; provider: string }>('/v1/triage', { text, catalog, subject: `${c.actor.orgId}:${c.actor.id}` });
    if (!res) return { suggestions: [], provider: 'unavailable' };
    // Model çıktısı yalnız katalogdaki anahtarlarla sınırlanır (AI: araç yetkisi yok, çıktı doğrulanır).
    const allowed = new Set(catalog.map((t) => t.key));
    return { provider: res.provider, suggestions: res.suggestions.filter((s) => allowed.has(s.key)).slice(0, 3).map((s) => ({ ...s, name: catalog.find((t) => t.key === s.key)!.name })) };
  });

  // ---- talepler -----------------------------------------------------------------------------
  app.get('/tickets', async (req) => {
    const q = z.object({ view: z.enum(['mine', 'assigned', 'team', 'waiting_requester', 'unowned', 'open', 'all', 'closed']).default('open'), q: z.string().max(100).optional() }).parse(req.query);
    return views.listTickets(ctx(req), q.view, q.q);
  });
  app.post('/tickets', async (req) => {
    const c = ctx(req);
    const b = z
      .object({
        typeKey: z.string().max(80),
        fields: z.record(z.string(), z.unknown()).default({}),
        title: z.string().max(200).optional(),
        description: z.string().max(8000).optional(),
        requesterId: z.string().max(64).optional(),
        customer: z.string().max(120).optional(),
      })
      .parse(req.body);
    const t = await engine.createTicket(db, c, { ...b, source: 'portal' });
    return { number: t.number };
  });
  app.get('/tickets/:number', async (req) => views.ticketDetail(ctx(req), num.parse((req.params as { number: string }).number)));

  const TicketAction = z.discriminatedUnion('action', [
    z.object({ action: z.literal('claim') }),
    z.object({ action: z.literal('assign'), userId: z.string().max(64) }),
    z.object({ action: z.literal('transfer'), teamKey: z.string().max(60), reason: z.string().max(500), misroute: z.boolean().optional() }),
    z.object({ action: z.literal('resolve'), reply: z.string().max(8000) }),
    z.object({ action: z.literal('accept') }),
    z.object({ action: z.literal('reopen'), reason: z.string().max(500) }),
    z.object({ action: z.literal('cancel'), reason: z.string().max(500) }),
    z.object({ action: z.literal('change_scope'), fields: z.record(z.string(), z.unknown()), reason: z.string().max(500) }),
    z.object({ action: z.literal('link_work'), workOrderNumber: z.number().int().positive() }),
  ]);
  app.post('/tickets/:number/actions', async (req) => {
    await engine.ticketAction(db, ctx(req), num.parse((req.params as { number: string }).number), TicketAction.parse(req.body));
    return { ok: true };
  });
  app.post('/tickets/:number/comments', async (req) => {
    const b = z.object({ body: z.string().min(1).max(8000), visibility: z.enum(['public', 'internal']) }).parse(req.body);
    await engine.comment(db, ctx(req), num.parse((req.params as { number: string }).number), b.body, b.visibility);
    return { ok: true };
  });

  /** Benzer kayıtlar: yalnız kullanıcının zaten görebildiği açık talepler aday olur (AZ-03). */
  app.get('/tickets/:number/similar', async (req) => {
    const c = ctx(req);
    const d = await views.ticketDetail(c, num.parse((req.params as { number: string }).number));
    if (d.view !== 'staff') return { matches: [], provider: 'none' };
    const candidates = (await views.listTickets(c, 'open')).filter((t) => t.number !== d.ticket.number).slice(0, 200);
    const res = await ai<{ matches: { id: string; score: number }[]; provider: string }>('/v1/similar', {
      text: `${d.ticket.title}\n${d.ticket.description ?? ''}`.slice(0, 7000),
      candidates: candidates.map((t) => ({ id: String(t.number), text: `${t.title} ${t.type}` })),
    });
    if (!res) return { matches: [], provider: 'unavailable' };
    return {
      provider: res.provider,
      matches: res.matches
        .map((m) => ({ ...candidates.find((t) => String(t.number) === m.id), score: m.score }))
        .filter((m) => m.number)
        .slice(0, 5),
    };
  });

  /** Talep sahibine sade durum özeti: yalnız herkese açık bilgiler modele gider. */
  app.post('/tickets/:number/summary', async (req) => {
    const c = ctx(req);
    const d = await views.ticketDetail(c, num.parse((req.params as { number: string }).number));
    const facts = {
      subject: `${c.actor.orgId}:${c.actor.id}`, // AI-03: kullanıcı başı günlük bütçe
      title: d.ticket.title,
      status: d.ticket.statusLabel,
      next: `${d.ticket.next.who}: ${d.ticket.next.text}`,
      events: d.timeline.filter((e) => !e.internal && e.type === 'event').map((e) => e.text).slice(-12),
    };
    const res = await ai<{ summary: string; provider: string }>('/v1/summarize', facts);
    return res ?? { summary: d.summary, provider: 'rules' };
  });

  // ---- iş emirleri, kuyruk, onay, kontrol ---------------------------------------------------
  const WoAction = z.discriminatedUnion('action', [
    z.object({ action: z.literal('start') }),
    z.object({ action: z.literal('assign'), userId: z.string().max(64) }),
    z.object({ action: z.literal('wait'), reason: z.string().max(300) }),
    z.object({ action: z.literal('complete'), outputs: z.record(z.string(), z.union([z.string(), z.number()])).optional(), note: z.string().max(2000).optional() }),
    z.object({ action: z.literal('fail'), reason: z.string().max(300) }),
  ]);
  app.post('/work-orders/:id/actions', async (req) => {
    await engine.workOrderAction(db, ctx(req), z.string().max(64).parse((req.params as { id: string }).id), WoAction.parse(req.body));
    return { ok: true };
  });
  app.get('/queue', async (req) => views.workQueue(ctx(req), z.object({ scope: z.enum(['team', 'all']).default('team') }).parse(req.query).scope));
  app.get('/approvals', async (req) => views.approvalsInbox(ctx(req)));
  app.post('/approvals/:id/decide', async (req) => {
    const b = z.object({ decision: z.enum(['approve', 'reject', 'info']), reason: z.string().max(1000).optional() }).parse(req.body);
    await engine.decide(db, ctx(req), z.string().max(64).parse((req.params as { id: string }).id), b.decision, b.reason);
    return { ok: true };
  });
  app.post('/controls/:id/observe', async (req) => {
    const b = z.object({ status: z.enum(['passed', 'failed', 'waived']), observed: z.string().max(300).optional(), source: z.string().max(120).optional(), evidence: z.string().max(2000).optional() }).parse(req.body);
    await engine.observeControl(db, ctx(req), z.string().max(64).parse((req.params as { id: string }).id), b);
    return { ok: true };
  });

  // ---- varlıklar ve yükümlülükler -----------------------------------------------------------
  app.get('/assets', async (req) => views.listAssets(ctx(req)));
  app.get('/assets/:id', async (req) => views.assetCard(ctx(req), z.string().max(64).parse((req.params as { id: string }).id)));
  app.post('/assets/:id/observe', async (req) => {
    const b = z.object({ observed: z.record(z.string(), z.union([z.string(), z.number()])), source: z.string().max(120) }).parse(req.body);
    await engine.observeAsset(db, ctx(req), z.string().max(64).parse((req.params as { id: string }).id), b.observed, b.source);
    return { ok: true };
  });
  app.get('/obligations', async (req) => views.obligations(ctx(req), z.object({ days: z.coerce.number().int().min(1).max(365).default(60) }).parse(req.query).days));
  app.post('/obligations/:id', async (req) => {
    const b = z.discriminatedUnion('action', [z.object({ action: z.literal('remove') }), z.object({ action: z.literal('renew'), until: z.string().regex(/^\d{4}-\d{2}-\d{2}$/), reason: z.string().min(3).max(1000) })]).parse(req.body);
    const t = await engine.obligationAction(db, ctx(req), z.string().max(64).parse((req.params as { id: string }).id), b);
    return { number: t.number };
  });

  // ---- raporlar ve denetim ------------------------------------------------------------------
  app.get('/reports', async (req) => views.reports(ctx(req)));
  app.get('/audit', async (req) => {
    const c = ctx(req);
    if (!hasRole(c.actor, 'admin') && !hasRole(c.actor, 'auditor')) throw forbidden('Denetim kaydı yönetici ve denetçi içindir.');
    const q = z.object({ limit: z.coerce.number().int().min(1).max(500).default(200), action: z.string().max(60).optional() }).parse(req.query);
    const rows = await db.query(
      `select id::text as id, at, actor_label, action, object_type, object_id, outcome, reason, data, request_id, ip, hash from audit_log
       where org_id = $1 and ($3::text is null or action like $3 || '%') order by audit_log.id desc limit $2`,
      [c.actor.orgId, q.limit, q.action ?? null],
    );
    await audit(db, c, { action: 'audit.read', data: { limit: q.limit } });
    return rows;
  });
  app.get('/audit/verify', async (req) => {
    const c = ctx(req);
    if (!hasRole(c.actor, 'admin') && !hasRole(c.actor, 'auditor')) throw forbidden();
    const rows = await db.query<{ id: string; org_id: string | null; at: Date; actor_id: string | null; action: string; object_type: string | null; object_id: string | null; outcome: string; reason: string | null; data: unknown; request_id: string | null; prev_hash: string; hash: string }>(
      'select id::text as id, org_id, at, actor_id, action, object_type, object_id, outcome, reason, data, request_id, prev_hash, hash from audit_log order by audit_log.id', // id metne çevrildi; sıralama sayısal sütunla
    );
    // Zincir kurumlar arası tektir; yanıtta yalnız bu kurumun kayıt sayısı ve kimliği görünür (AZ-03).
    let prev = 'genesis';
    const mine = rows.filter((r) => r.org_id === c.actor.orgId).length;
    for (const r of rows) {
      if (r.prev_hash !== prev || auditHash(prev, r) !== r.hash) return { ok: false, checked: mine, brokenAt: r.org_id === c.actor.orgId ? r.id : null };
      prev = r.hash;
    }
    return { ok: true, checked: mine };
  });

  // ---- yönetim paneli -----------------------------------------------------------------------
  app.get('/admin/overview', async (req) => {
    const c = admin(req);
    const o = c.actor.orgId;
    const [products, types, teams, rules, clients, connectors, users] = await Promise.all([
      db.query('select p.id, p.key, p.name, p.description, p.archived, t.name as team, u.name as owner from products p left join teams t on t.id = p.default_team_id left join users u on u.id = p.owner_id where p.org_id = $1 order by p.name', [o]),
      db.query("select r.key, r.name, r.family, r.version, r.active, r.spec, p.name as product, t.key as team_key, t.name as team, (select count(*)::int from tickets x where x.type_id = r.id and x.status in ('new','awaiting_approval','waiting_requester','in_progress','validating')) as open from request_types r left join products p on p.id = r.product_id left join teams t on t.id = r.owner_team_id where r.org_id = $1 order by r.family, r.name", [o]),
      db.query('select t.key, t.name, t.department, (select count(*)::int from team_members m where m.team_id = t.id) as members from teams t where t.org_id = $1 order by t.department, t.name', [o]),
      db.query('select r.id, r.position, r.name, r.conditions, r.active, t.name as team from routing_rules r join teams t on t.id = r.team_id where r.org_id = $1 order by r.position', [o]),
      db.query('select id, name, key_prefix, created_at, last_used_at, revoked_at from api_clients where org_id = $1 order by created_at', [o]),
      db.query('select id, kind, name, mode, status, last_success_at, last_error, blind_spots from connectors where org_id = $1 order by name', [o]),
      db.query('select id, name, email, title, roles, active, totp_enabled from users where org_id = $1 and not is_service order by name', [o]),
    ]);
    return { products, types, teams, rules, clients, connectors, users, roles: ROLE_LABELS };
  });
  app.post('/admin/products', async (req) => {
    const c = admin(req);
    const b = z.object({ key: z.string().regex(/^[a-z][a-z0-9-]{1,30}$/), name: z.string().min(2).max(80), description: z.string().max(300).optional(), teamKey: z.string().max(60) }).parse(req.body);
    const [team] = await db.query<{ id: string }>('select id from teams where org_id = $1 and key = $2', [c.actor.orgId, b.teamKey]);
    if (!team) throw bad('Ekip bulunamadı.');
    const [dup] = await db.query('select 1 from products where org_id = $1 and key = $2', [c.actor.orgId, b.key]);
    if (dup) throw conflict('Bu anahtarla bir ürün var.');
    const pid = id();
    await db.query('insert into products (id, org_id, key, name, description, owner_id, default_team_id) values ($1,$2,$3,$4,$5,$6,$7)', [pid, c.actor.orgId, b.key, b.name, b.description ?? null, c.actor.id, team.id]);
    await audit(db, c, { action: 'admin.product.create', objectType: 'product', objectId: pid, data: { key: b.key } });
    return { ok: true };
  });

  const TypeBody = z.object({
    key: z.string().regex(/^[a-z][a-z0-9-]{1,40}$/),
    name: z.string().min(2).max(80),
    family: z.string().min(2).max(60),
    description: z.string().max(500).default(''),
    productKey: z.string().max(40),
    teamKey: z.string().max(60),
    keywords: z.array(z.string().max(40)).max(30).default([]),
    spec: z.unknown(),
  });
  /** Yeni ürün türü panelden eklenir; çalışan kayıtlar kendi tanım sürümüyle sürer (generik olma kabul testi). */
  const saveType = async (c: Ctx, b: z.infer<typeof TypeBody>, existing: boolean) => {
    const spec = parseSpec(b.spec);
    const o = c.actor.orgId;
    const teamKeys = new Set((await db.query<{ key: string }>('select key from teams where org_id = $1', [o])).map((t) => t.key));
    for (const k of [b.teamKey, ...spec.plan.map((p) => p.team), ...spec.controls.map((x) => x.team)]) if (!teamKeys.has(k)) throw bad(`Bilinmeyen ekip: ${k}`);
    for (const a of spec.approvals) if (a.kind === 'role' && !ROLE_LABELS[a.role ?? '']) throw bad(`Bilinmeyen onay rolü: ${a.role}`);
    const [p] = await db.query<{ id: string }>('select id from products where org_id = $1 and key = $2', [o, b.productKey]);
    if (!p) throw bad('Ürün bulunamadı.');
    const [team] = await db.query<{ id: string }>('select id from teams where org_id = $1 and key = $2', [o, b.teamKey]);
    if (existing) {
      const r = await db.query(
        'update request_types set name = $3, family = $4, description = $5, product_id = $6, owner_team_id = $7, spec = $8::jsonb, keywords = $9::text[], version = version + 1, updated_at = now() where org_id = $1 and key = $2 returning version',
        [o, b.key, b.name, b.family, b.description, p.id, team!.id, JSON.stringify(spec), b.keywords],
      );
      if (!r.length) throw notFound();
    } else {
      const [dup] = await db.query('select 1 from request_types where org_id = $1 and key = $2', [o, b.key]);
      if (dup) throw conflict('Bu anahtarla bir katalog kalemi var.');
      await db.query('insert into request_types (id, org_id, product_id, key, name, family, description, owner_team_id, spec, keywords) values ($1,$2,$3,$4,$5,$6,$7,$8,$9::jsonb,$10::text[])', [
        id(),
        o,
        p.id,
        b.key,
        b.name,
        b.family,
        b.description,
        team!.id,
        JSON.stringify(spec),
        b.keywords,
      ]);
    }
    await audit(db, c, { action: existing ? 'admin.type.update' : 'admin.type.create', objectType: 'request_type', objectId: b.key });
  };
  app.post('/admin/request-types', async (req) => {
    await saveType(admin(req), TypeBody.parse(req.body), false);
    return { ok: true };
  });
  app.put('/admin/request-types/:key', async (req) => {
    const b = TypeBody.parse(req.body);
    if (b.key !== (req.params as { key: string }).key) throw bad('Anahtar değiştirilemez.');
    await saveType(admin(req), b, true);
    return { ok: true };
  });
  app.get('/admin/request-types/:key', async (req) => {
    const c = admin(req);
    const [r] = await db.query('select r.key, r.name, r.family, r.description, r.keywords, r.spec, r.version, p.key as product_key, t.key as team_key from request_types r left join products p on p.id = r.product_id left join teams t on t.id = r.owner_team_id where r.org_id = $1 and r.key = $2', [
      c.actor.orgId,
      (req.params as { key: string }).key,
    ]);
    if (!r) throw notFound();
    return r;
  });
  app.post('/admin/request-types/:key/toggle', async (req) => {
    const c = admin(req);
    // Kaldırılan tanım arşivlenir: açık kayıtlar geçmişini ve iş akışı sürümünü korur.
    const r = await db.query('update request_types set active = not active where org_id = $1 and key = $2 returning active', [c.actor.orgId, (req.params as { key: string }).key]);
    if (!r.length) throw notFound();
    await audit(db, c, { action: 'admin.type.toggle', objectType: 'request_type', objectId: (req.params as { key: string }).key });
    return { ok: true };
  });
  app.post('/admin/rules', async (req) => {
    const c = admin(req);
    const b = z
      .object({ name: z.string().min(3).max(120), productKey: z.string().max(40).optional(), typeKey: z.string().max(40).optional(), field: z.string().max(40).optional(), equals: z.string().max(80).optional(), teamKey: z.string().max(60) })
      .parse(req.body);
    if (!b.productKey && !b.typeKey && !b.field) throw bad('En az bir koşul gerekli.');
    const [team] = await db.query<{ id: string }>('select id from teams where org_id = $1 and key = $2', [c.actor.orgId, b.teamKey]);
    if (!team) throw bad('Ekip bulunamadı.');
    const [pos] = await db.query<{ n: number }>('select coalesce(max(position),0)::int + 1 as n from routing_rules where org_id = $1', [c.actor.orgId]);
    await db.query('insert into routing_rules (id, org_id, position, name, conditions, team_id) values ($1,$2,$3,$4,$5::jsonb,$6)', [
      id(),
      c.actor.orgId,
      pos!.n,
      b.name,
      JSON.stringify({ productKey: b.productKey || undefined, typeKey: b.typeKey || undefined, field: b.field || undefined, equals: b.equals || undefined }),
      team.id,
    ]);
    await audit(db, c, { action: 'admin.rule.create', data: { name: b.name } });
    return { ok: true };
  });
  app.post('/admin/rules/:id/toggle', async (req) => {
    const c = admin(req);
    await db.query('update routing_rules set active = not active where org_id = $1 and id = $2', [c.actor.orgId, (req.params as { id: string }).id]);
    await audit(db, c, { action: 'admin.rule.toggle', objectId: (req.params as { id: string }).id });
    return { ok: true };
  });
  app.post('/admin/api-clients', async (req) => {
    const c = admin(req);
    const name = z.object({ name: z.string().min(3).max(80) }).parse(req.body).name;
    const raw = 'sl_' + token(24);
    const svc = id();
    await db.query('insert into users (id, org_id, email, name, title, roles, is_service) values ($1,$2,$3,$4,$5,$6::text[],true)', [svc, c.actor.orgId, `api-${svc.slice(0, 8)}@sistem.local`, name, 'Bağlı uygulama', []]);
    const cid = id();
    await db.query('insert into api_clients (id, org_id, name, key_hash, key_prefix, service_user_id, created_by) values ($1,$2,$3,$4,$5,$6,$7)', [cid, c.actor.orgId, name, sha256(raw), raw.slice(0, 7), svc, c.actor.id]);
    await audit(db, c, { action: 'admin.api_client.create', objectType: 'api_client', objectId: cid });
    // Anahtar yalnız bir kez gösterilir; özeti saklanır.
    return { id: cid, key: raw };
  });
  app.post('/admin/api-clients/:id/revoke', async (req) => {
    const c = admin(req);
    await db.query('update api_clients set revoked_at = now() where org_id = $1 and id = $2 and revoked_at is null', [c.actor.orgId, (req.params as { id: string }).id]);
    await audit(db, c, { action: 'admin.api_client.revoke', objectType: 'api_client', objectId: (req.params as { id: string }).id });
    return { ok: true };
  });
  app.post('/admin/users/:id/roles', async (req) => {
    const c = admin(req);
    const uid = z.string().max(64).parse((req.params as { id: string }).id);
    const roles = z.object({ roles: z.array(z.enum(Object.keys(ROLE_LABELS) as [string, ...string[]])).max(10) }).parse(req.body).roles;
    // AZ-05: yönetici kendi yönetici rolünü kaldıramaz (kurumda yöneticisiz kalma ve kendini kilitleme).
    if (uid === c.actor.id && !roles.includes('admin')) throw bad('Kendi yönetici rolünüzü kaldıramazsınız.');
    const r = await db.query('update users set roles = $3::text[] where org_id = $1 and id = $2 and not is_service returning id', [c.actor.orgId, uid, roles]);
    if (!r.length) throw notFound();
    await revokeUserSessions(db, uid); // SES-04: yetki değişiminde oturumlar düşer.
    await audit(db, c, { action: 'admin.user.roles', objectType: 'user', objectId: uid, data: { roles } });
    return { ok: true };
  });
  app.post('/admin/connectors/:id/sync', async (req) => {
    const c = admin(req);
    const r = await db.query<{ status: string }>("update connectors set last_success_at = now(), last_error = null, status = case when status = 'not_configured' then status else 'ok' end where org_id = $1 and id = $2 returning status", [
      c.actor.orgId,
      (req.params as { id: string }).id,
    ]);
    if (!r.length) throw notFound();
    if (r[0]!.status === 'not_configured') throw conflict('Bağlayıcı yapılandırılmamış.');
    await audit(db, c, { action: 'admin.connector.sync', objectId: (req.params as { id: string }).id });
    return { ok: true };
  });

  // ---- bağlı uygulamalar için API (anahtarla, idempotent) ----------------------------------
  const apiClient = async (req: FastifyRequest) => {
    const h = req.headers.authorization;
    if (!h?.startsWith('Bearer sl_')) throw new AppError(401, 'unauthenticated', 'API anahtarı gerekli.');
    const [cl] = await db.query<{ id: string; org_id: string; service_user_id: string; revoked_at: Date | null }>('select id, org_id, service_user_id, revoked_at from api_clients where key_hash = $1', [
      sha256(h.slice(7)),
    ]);
    if (!cl || cl.revoked_at) throw new AppError(401, 'unauthenticated', 'API anahtarı geçersiz.');
    await db.query('update api_clients set last_used_at = now() where id = $1', [cl.id]);
    const { loadActor } = await import('./domain/context.ts');
    const actor = (await loadActor(db, cl.service_user_id)) as Actor;
    return { client: cl, ctx: { db, actor, now: new Date(), requestId: req.id, ip: req.clientIp } as Ctx };
  };
  const Event = z.object({
    event_id: z.string().min(1).max(200),
    external_ref: z.string().max(200).optional(),
    type: z.string().max(80).default('general'),
    product: z.string().max(40).optional(),
    title: z.string().min(3).max(200),
    description: z.string().max(8000).optional(),
    requester_email: z.string().email().optional(),
    customer: z.string().max(120).optional(),
    fields: z.record(z.string(), z.unknown()).optional(),
  });
  /** Aynı olay tekrar gelirse aynı sonuç döner; aynı dış kayda ait yeni olay mevcut talebin geçmişine eklenir. */
  app.post('/api/v1/events', async (req, reply) => {
    const { client, ctx: c } = await apiClient(req);
    const e = Event.parse(req.body);
    const [seen] = await db.query<{ response: unknown }>('select response from inbound_events where client_id = $1 and event_id = $2', [client.id, e.event_id]);
    if (seen) return reply.code(200).send({ ...(seen.response as object), duplicate: true });
    const result = await db.tx(async (q) => {
      let requesterId: string | undefined;
      if (e.requester_email) requesterId = (await q.query<{ id: string }>('select id from users where org_id = $1 and email = $2 and active', [client.org_id, e.requester_email.toLowerCase()]))[0]?.id;
      if (e.external_ref) {
        const [open] = await q.query<{ id: string; number: number }>(
          "select id, number from tickets where org_id = $1 and api_client_id = $2 and external_ref = $3 and status in ('new','awaiting_approval','waiting_requester','in_progress','validating') limit 1",
          [client.org_id, client.id, e.external_ref],
        );
        if (open) {
          await engine.event(q, { ...c, db: q }, open.id, 'inbound.event', `Kaynak uygulamadan yeni olay: ${e.title}`, false, { event_id: e.event_id });
          return { ticket: `TK-${open.number}`, number: open.number, appended: true };
        }
      }
      const t = await engine.createTicket(q, { ...c, db: q }, {
        typeKey: e.type,
        fields: e.fields ?? {},
        title: e.title,
        description: e.description,
        requesterId,
        customer: e.customer,
        source: 'api',
        externalRef: e.external_ref,
        apiClientId: client.id,
        productKey: e.product,
      });
      return { ticket: `TK-${t.number}`, number: t.number, appended: false };
    });
    // Eşzamanlı aynı olay: benzersizlik kısıtı ikinciyi düşürür, ilk sonucu döneriz (BUS-02).
    const ins = await db.query('insert into inbound_events (id, org_id, client_id, event_id, external_ref, response) values ($1,$2,$3,$4,$5,$6::jsonb) on conflict (client_id, event_id) do nothing returning id', [
      id(),
      client.org_id,
      client.id,
      e.event_id,
      e.external_ref ?? null,
      JSON.stringify(result),
    ]);
    if (!ins.length) {
      const [first] = await db.query<{ response: unknown }>('select response from inbound_events where client_id = $1 and event_id = $2', [client.id, e.event_id]);
      return reply.code(200).send({ ...(first!.response as object), duplicate: true });
    }
    return reply.code(201).send(result);
  });
  app.get('/api/v1/tickets/:number', async (req) => {
    const { client, ctx: c } = await apiClient(req);
    const n = num.parse((req.params as { number: string }).number);
    const [t] = await db.query<engine.TicketRow>('select * from tickets where org_id = $1 and number = $2 and api_client_id = $3', [client.org_id, n, client.id]);
    if (!t) throw notFound();
    // Bağlı uygulama yalnız kendi açtığı kaydın izin verilen alanlarını görür.
    return { ticket: `TK-${t.number}`, status: t.status, status_label: views.STATUS_LABELS[t.status], updated_at: t.updated_at, external_ref: t.external_ref, actor: c.actor.name };
  });

  void isBroadReader;
}
