import type { Db, Queryable } from '../db/index.ts';
import { addHours, AppError, bad, conflict, forbidden, id, notFound } from '../lib/util.ts';
import { matches, parseSpec, scopeOf, validateFields, type TypeSpec } from './catalog.ts';
import { audit, hasRole, isBroadReader, ROLE_LABELS, type Actor, type Ctx } from './context.ts';

/**
 * İş akışı motoru. Talep -> onay -> iş emirleri -> kontroller -> teslim -> yaşam sonu.
 * BUS-01: durum yalnız buradaki eylemlerle değişir; serbest PATCH yok. BUS-02: her karar tek işlem içinde ve
 * "WHERE status = beklenen" koşuluyla yazılır; iki eşzamanlı istekten yalnız biri etki üretir.
 */

export type Status = 'new' | 'awaiting_approval' | 'waiting_requester' | 'in_progress' | 'validating' | 'resolved' | 'closed' | 'rejected' | 'cancelled';
export const OPEN_STATUSES: Status[] = ['new', 'awaiting_approval', 'waiting_requester', 'in_progress', 'validating'];

export interface Snapshot {
  key: string;
  name: string;
  family: string;
  spec: TypeSpec;
}

export interface TicketRow {
  id: string;
  org_id: string;
  number: number;
  type_id: string;
  type_version: number;
  type_snapshot: Snapshot;
  product_id: string | null;
  title: string;
  description: string;
  requester_id: string;
  opened_by_id: string;
  customer: string | null;
  source: string;
  external_ref: string | null;
  owner_team_id: string | null;
  assignee_id: string | null;
  priority: string;
  status: Status;
  status_since: Date;
  waiting_reason: string | null;
  fields: Record<string, unknown>;
  scope_version: number;
  reassign_count: number;
  misroute_count: number;
  followup_of: string | null;
  due_at: Date | null;
  expires_at: Date | null;
  first_response_at: Date | null;
  created_at: Date;
  updated_at: Date;
  resolved_at: Date | null;
  closed_at: Date | null;
}

export interface WorkOrderRow {
  id: string;
  org_id: string;
  number: number;
  ticket_id: string;
  plan_key: string;
  title: string;
  team_id: string;
  assignee_id: string | null;
  status: 'blocked' | 'ready' | 'in_progress' | 'done' | 'cancelled';
  depends_on: string[];
  output_spec: { key: string; label: string; type?: string }[];
  outputs: Record<string, unknown>;
  inputs: Record<string, unknown>;
  public_note: string | null;
  waiting_reason: string | null;
  result: string | null;
  attempts: number;
  due_at: Date | null;
  ready_at: Date | null;
  started_at: Date | null;
  completed_at: Date | null;
  created_at: Date;
}

const TEMP_KINDS = ['vpn_access', 'firewall_rule', 'vm', 'risk_exception', 'certificate', 'access'];

// ---- yardımcılar ------------------------------------------------------------------------------

async function nextNumber(q: Queryable, orgId: string, name: string, start: number): Promise<number> {
  const [r] = await q.query<{ value: number }>(
    `insert into counters (org_id, name, value) values ($1, $2, $3)
     on conflict (org_id, name) do update set value = counters.value + 1 returning value`,
    [orgId, name, start],
  );
  return r!.value;
}

export async function event(q: Queryable, ctx: Ctx, ticketId: string, kind: string, summary: string, pub: boolean, data: Record<string, unknown> = {}) {
  await q.query(
    `insert into ticket_events (org_id, ticket_id, actor_id, kind, summary, public, data, created_at) values ($1,$2,$3,$4,$5,$6,$7::jsonb,$8)`,
    [ctx.actor.orgId, ticketId, ctx.actor.id, kind, summary, pub, JSON.stringify(data), ctx.now],
  );
}

async function teamId(q: Queryable, orgId: string, key: string): Promise<string> {
  const [t] = await q.query<{ id: string }>('select id from teams where org_id = $1 and key = $2', [orgId, key]);
  if (!t) throw bad(`Ekip bulunamadı: ${key}`);
  return t.id;
}

async function teamName(q: Queryable, tid: string | null) {
  if (!tid) return 'Atanmamış';
  const [t] = await q.query<{ name: string }>('select name from teams where id = $1', [tid]);
  return t?.name ?? 'Ekip';
}

async function userName(q: Queryable, uid: string | null) {
  if (!uid) return '';
  const [u] = await q.query<{ name: string }>('select name from users where id = $1', [uid]);
  return u?.name ?? '';
}

export async function getTicket(q: Queryable, orgId: string, ref: { id?: string; number?: number }): Promise<TicketRow> {
  const rows = ref.id
    ? await q.query<TicketRow>('select * from tickets where org_id = $1 and id = $2', [orgId, ref.id])
    : await q.query<TicketRow>('select * from tickets where org_id = $1 and number = $2', [orgId, ref.number]);
  if (!rows[0]) throw notFound('Talep bulunamadı.');
  return rows[0];
}

export const isRequesterOf = (a: Actor, t: TicketRow) => a.id === t.requester_id || a.id === t.opened_by_id;
export const inTeam = (a: Actor, teamId: string | null) => !!teamId && a.teamIds.includes(teamId);

/** AZ-01: talebi görme kararı; listeler de aynı kuralı SQL olarak uygular (visibilitySql). */
export async function canView(q: Queryable, a: Actor, t: TicketRow): Promise<'staff' | 'requester' | null> {
  if (t.org_id !== a.orgId) return null;
  if (isBroadReader(a) || inTeam(a, t.owner_team_id)) return 'staff';
  const [hit] = await q.query<{ n: number }>(
    `select 1 as n where exists (select 1 from work_orders w where w.ticket_id = $1 and w.team_id = any($2::text[]))
        or exists (select 1 from approvals ap where ap.ticket_id = $1 and (ap.approver_id = $3 or ap.role = any($4::text[])))
        or exists (select 1 from ticket_links l join work_orders w on w.id = l.work_order_id where l.ticket_id = $1 and w.team_id = any($2::text[]))`,
    [t.id, a.teamIds, a.id, a.roles],
  );
  if (hit) return 'staff';
  if (isRequesterOf(a, t)) return 'requester';
  return null;
}

/** Liste ve panolarda aynı görünürlük kuralı (AZ-03). Parametreler: $1 org, $2 kullanıcı, $3 ekipler, $4 roller, $5 geniş okuma. */
export const visibilitySql = (alias = 't') => `${alias}.org_id = $1 and (
  $5::boolean
  or ${alias}.requester_id = $2 or ${alias}.opened_by_id = $2
  or ${alias}.owner_team_id = any($3::text[])
  or exists (select 1 from work_orders vw where vw.ticket_id = ${alias}.id and vw.team_id = any($3::text[]))
  or exists (select 1 from approvals va where va.ticket_id = ${alias}.id and (va.approver_id = $2 or va.role = any($4::text[])))
)`;
export const visibilityParams = (a: Actor) => [a.orgId, a.id, a.teamIds, a.roles, isBroadReader(a)];

async function setStatus(q: Queryable, ctx: Ctx, t: TicketRow, to: Status, extra: { waiting?: string | null } = {}) {
  await q.query(
    `update tickets set status = $2, status_since = case when status = $2 then status_since else $3 end, waiting_reason = $4, updated_at = $3,
       resolved_at = case when $2 = 'resolved' then $3 when $2 in ('in_progress','validating','awaiting_approval','new') then null else resolved_at end,
       closed_at = case when $2 in ('closed','rejected','cancelled') then $3 else closed_at end
     where id = $1`,
    [t.id, to, ctx.now, extra.waiting ?? null],
  );
  t.status = to;
}

// ---- talep oluşturma --------------------------------------------------------------------------

export interface CreateInput {
  typeKey: string;
  fields: Record<string, unknown>;
  title?: string;
  description?: string;
  requesterId?: string;
  customer?: string;
  source?: 'portal' | 'api' | 'system';
  externalRef?: string;
  apiClientId?: string;
  followupOf?: string;
  /** Bağlı uygulama kendi ürününü bildirir; yönlendirme kuralları bu ürüne göre çalışır. */
  productKey?: string;
}

export async function createTicket(db: Db | Queryable, ctx: Ctx, input: CreateInput): Promise<TicketRow> {
  const run = async (q: Queryable) => {
    const [type] = await q.query<{ id: string; key: string; name: string; family: string; version: number; spec: unknown; product_id: string | null; owner_team_id: string | null; active: boolean }>(
      'select id, key, name, family, version, spec, product_id, owner_team_id, active from request_types where org_id = $1 and key = $2',
      [ctx.actor.orgId, input.typeKey],
    );
    if (!type || !type.active) throw notFound('Katalog kalemi bulunamadı.');
    const spec = parseSpec(type.spec);
    const fields = validateFields(spec, input.fields ?? {});

    // Başkası adına talep: talep sahibi aynı kurumda olmalı (AZ-04).
    let requesterId = ctx.actor.id;
    if (input.requesterId && input.requesterId !== ctx.actor.id) {
      const [r] = await q.query<{ id: string }>('select id from users where id = $1 and org_id = $2 and active', [input.requesterId, ctx.actor.orgId]);
      if (!r) throw bad('Talep sahibi bulunamadı.');
      requesterId = r.id;
    }
    // Kullanıcı seçen alanlar da aynı kurumdan olmalı.
    for (const f of spec.fields.filter((x) => x.type === 'user')) {
      const v = fields[f.key];
      if (v === undefined) continue;
      const [u] = await q.query<{ id: string }>('select id from users where id = $1 and org_id = $2 and active', [v, ctx.actor.orgId]);
      if (!u) throw bad(`"${f.label}" için seçilen kişi bulunamadı.`);
    }

    if (input.productKey) {
      const [p] = await q.query<{ id: string }>('select id from products where org_id = $1 and key = $2 and not archived', [ctx.actor.orgId, input.productKey]);
      if (!p) throw bad('Ürün bulunamadı.');
      type.product_id = p.id;
    }
    const ownerTeam = await route(q, ctx.actor.orgId, type, fields);
    const priority = spec.priority.field && spec.priority.map ? (spec.priority.map[String(fields[spec.priority.field])] ?? spec.priority.default) : spec.priority.default;
    const number = await nextNumber(q, ctx.actor.orgId, 'ticket', 1001);
    const title =
      input.title?.trim() ||
      [type.name, ...(spec.titleFrom ?? []).map((k) => fields[k]).filter((v) => v !== undefined && v !== '')].join(' · ');
    const snapshot: Snapshot = { key: type.key, name: type.name, family: type.family, spec };
    const t: TicketRow = {
      id: id(),
      org_id: ctx.actor.orgId,
      number,
      type_id: type.id,
      type_version: type.version,
      type_snapshot: snapshot,
      product_id: type.product_id,
      title: title.slice(0, 200),
      description: (input.description ?? '').slice(0, 8000),
      requester_id: requesterId,
      opened_by_id: ctx.actor.id,
      customer: input.customer?.slice(0, 120) ?? null,
      source: input.source ?? 'portal',
      external_ref: input.externalRef ?? null,
      owner_team_id: ownerTeam,
      assignee_id: null,
      priority,
      status: 'new',
      status_since: ctx.now,
      waiting_reason: null,
      fields,
      scope_version: 1,
      reassign_count: 0,
      misroute_count: 0,
      followup_of: input.followupOf ?? null,
      due_at: spec.sla.resolveHours ? addHours(ctx.now, spec.sla.resolveHours) : null,
      expires_at: spec.asset?.expiresFrom && fields[spec.asset.expiresFrom] ? new Date(String(fields[spec.asset.expiresFrom]) + 'T23:59:00') : null,
      first_response_at: null,
      created_at: ctx.now,
      updated_at: ctx.now,
      resolved_at: null,
      closed_at: null,
    };
    await q.query(
      `insert into tickets (id, org_id, number, type_id, type_version, type_snapshot, product_id, title, description, requester_id, opened_by_id, customer, source,
         external_ref, api_client_id, owner_team_id, priority, status, status_since, fields, scope_version, followup_of, due_at, expires_at, created_at, updated_at)
       values ($1,$2,$3,$4,$5,$6::jsonb,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20::jsonb,1,$21,$22,$23,$19,$19)`,
      [t.id, t.org_id, t.number, t.type_id, t.type_version, JSON.stringify(snapshot), t.product_id, t.title, t.description, t.requester_id, t.opened_by_id, t.customer, t.source,
        t.external_ref, input.apiClientId ?? null, t.owner_team_id, t.priority, t.status, ctx.now, JSON.stringify(fields), t.followup_of, t.due_at, t.expires_at],
    );
    await q.query('insert into ticket_scopes (ticket_id, version, fields, reason, created_by, created_at) values ($1, 1, $2::jsonb, $3, $4, $5)', [
      t.id,
      JSON.stringify(scopeOf(spec, fields)),
      'İlk talep',
      ctx.actor.id,
      ctx.now,
    ]);
    const onBehalf = requesterId !== ctx.actor.id ? ` (${await userName(q, requesterId)} adına)` : '';
    await event(q, ctx, t.id, 'created', `${ctx.actor.name} talebi açtı${onBehalf}. Sorumlu ekip: ${await teamName(q, ownerTeam)}.`, true, { source: t.source });
    await audit(q, ctx, { action: 'ticket.create', objectType: 'ticket', objectId: t.id, data: { number, type: type.key, source: t.source } });

    const steps = await createApprovals(q, ctx, t, spec, 1);
    if (steps > 0) await setStatus(q, ctx, t, 'awaiting_approval');
    else await activateExecution(q, ctx, t, false);
    return t;
  };
  return 'tx' in db ? db.tx(run) : run(db);
}

/** Kurala göre sahip ekip: önce yönlendirme kuralları, sonra kalemin ekibi, sonra ürünün ekibi, en son genel inceleme. */
async function route(q: Queryable, orgId: string, type: { key: string; product_id: string | null; owner_team_id: string | null }, fields: Record<string, unknown>) {
  const rules = await q.query<{ conditions: { productKey?: string; typeKey?: string; field?: string; equals?: string }; team_id: string }>(
    'select conditions, team_id from routing_rules where org_id = $1 and active order by position',
    [orgId],
  );
  let productKey: string | null = null;
  if (type.product_id) productKey = (await q.query<{ key: string }>('select key from products where id = $1', [type.product_id]))[0]?.key ?? null;
  for (const r of rules) {
    const c = r.conditions;
    if (c.productKey && c.productKey !== productKey) continue;
    if (c.typeKey && c.typeKey !== type.key) continue;
    if (c.field && String(fields[c.field]) !== String(c.equals)) continue;
    return r.team_id;
  }
  if (type.owner_team_id) return type.owner_team_id;
  if (type.product_id) {
    const [p] = await q.query<{ default_team_id: string | null }>('select default_team_id from products where id = $1', [type.product_id]);
    if (p?.default_team_id) return p.default_team_id;
  }
  return (await q.query<{ id: string }>("select id from teams where org_id = $1 and key = 'triage'", [orgId]))[0]?.id ?? null;
}

async function createApprovals(q: Queryable, ctx: Ctx, t: TicketRow, spec: TypeSpec, scopeVersion: number): Promise<number> {
  const steps = spec.approvals.filter((s) => matches(s.when, t.fields));
  let seq = 0;
  for (const s of steps) {
    let approverId: string | null = null;
    let role: string | null = null;
    if (s.kind === 'manager') {
      const [r] = await q.query<{ manager_id: string | null }>('select manager_id from users where id = $1', [t.requester_id]);
      approverId = r?.manager_id ?? null;
      if (!approverId) role = 'portfolio';
    } else if (s.kind === 'service_owner') {
      approverId = typeof t.fields.service_owner === 'string' ? t.fields.service_owner : null;
    } else {
      role = s.role ?? null;
    }
    // Görev ayrılığı: talep sahibi kendi talebini onaylayamaz. Yöneticisi yoksa ya da kendisiyse role düşer.
    if (approverId && (approverId === t.requester_id || approverId === t.opened_by_id)) {
      approverId = null;
      role = 'portfolio';
    }
    seq++;
    await q.query(
      `insert into approvals (id, org_id, ticket_id, seq, step_key, label, kind, approver_id, role, risk, scope_version, status, activated_at, created_at)
       values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14)`,
      [id(), t.org_id, t.id, seq, s.key, s.label, s.kind, approverId, role, s.risk ?? null, scopeVersion, seq === 1 ? 'pending' : 'waiting', seq === 1 ? ctx.now : null, ctx.now],
    );
  }
  if (seq > 0) {
    const [first] = await q.query<{ label: string; approver_id: string | null; role: string | null }>(
      "select label, approver_id, role from approvals where ticket_id = $1 and status = 'pending'",
      [t.id],
    );
    const who = first?.approver_id ? await userName(q, first.approver_id) : ROLE_LABELS[first?.role ?? ''] ?? 'yetkili';
    await event(q, ctx, t.id, 'approval.requested', `${first?.label} bekleniyor: ${who}.`, true);
  }
  return seq;
}

/** Onaylar tamamlandıktan sonra iş emirlerini, kontrolleri ve gerekiyorsa varlığı oluşturur. */
async function activateExecution(q: Queryable, ctx: Ctx, t: TicketRow, hadApprovals: boolean) {
  const spec = t.type_snapshot.spec;
  const steps = spec.plan.filter((p) => matches(p.when, t.fields));
  const byKey = new Map<string, string>();
  for (const s of steps) byKey.set(s.key, id());
  for (const s of steps) {
    const deps = (s.after ?? []).map((k) => byKey.get(k)).filter((x): x is string => !!x);
    const number = await nextNumber(q, t.org_id, 'work_order', 201);
    await q.query(
      `insert into work_orders (id, org_id, number, ticket_id, plan_key, title, team_id, status, depends_on, output_spec, due_at, ready_at, created_at)
       values ($1,$2,$3,$4,$5,$6,$7,$8,$9::text[],$10::jsonb,$11,$12,$13)`,
      [byKey.get(s.key), t.org_id, number, t.id, s.key, s.title, await teamId(q, t.org_id, s.team), deps.length ? 'blocked' : 'ready', deps, JSON.stringify(s.outputs ?? []),
        s.dueHours ? addHours(ctx.now, s.dueHours) : null, deps.length ? null : ctx.now, ctx.now],
    );
  }
  for (const c of spec.controls.filter((x) => matches(x.when, t.fields))) {
    await q.query(
      `insert into controls (id, org_id, ticket_id, key, label, expected, team_id, status, created_at) values ($1,$2,$3,$4,$5,$6,$7,'pending',$8)`,
      [id(), t.org_id, t.id, c.key, c.label, c.expected, await teamId(q, t.org_id, c.team), ctx.now],
    );
  }
  if (spec.asset && !spec.asset.fromStep) await upsertAsset(q, ctx, t, {});

  if (steps.length) {
    await setStatus(q, ctx, t, 'in_progress');
    const ready = steps.filter((s) => !(s.after ?? []).some((k) => byKey.has(k)));
    const names = await Promise.all(ready.map(async (s) => `${await teamName(q, await teamId(q, t.org_id, s.team))} (${s.title})`));
    await event(q, ctx, t.id, 'execution.started', `${steps.length} iş emri oluşturuldu. Sıradaki: ${names.join(', ')}.`, true);
  } else if (hadApprovals) {
    // Planı olmayan onaylı talep (ör. risk kabulü): karar teslimdir; kontrol varsa doğrulamaya geçer.
    await setStatus(q, ctx, t, 'in_progress');
    await progress(q, ctx, t.id);
  }
}

// ---- onay kararları ---------------------------------------------------------------------------

export async function decide(db: Db, ctx: Ctx, approvalId: string, decision: 'approve' | 'reject' | 'info', reason?: string) {
  // LOG-01: reddedilen deneme, işlem geri alındıktan sonra ayrıca kaydedilir (işlem içindeki kayıt geri alınırdı).
  const denied: { id?: string; reason?: string } = {};
  try {
    return await decideTx(db, ctx, approvalId, decision, reason, denied);
  } catch (e) {
    if (denied.id) await audit(db, ctx, { action: 'approval.decide', objectType: 'approval', objectId: denied.id, outcome: 'denied', reason: denied.reason });
    throw e;
  }
}

function decideTx(db: Db, ctx: Ctx, approvalId: string, decision: 'approve' | 'reject' | 'info', reason: string | undefined, denied: { id?: string; reason?: string }) {
  return db.tx(async (q) => {
    const [ap] = await q.query<{ id: string; ticket_id: string; status: string; approver_id: string | null; role: string | null; label: string; scope_version: number; seq: number }>(
      'select * from approvals where id = $1 and org_id = $2',
      [approvalId, ctx.actor.orgId],
    );
    if (!ap) throw notFound('Onay kaydı bulunamadı.');
    const t = await getTicket(q, ctx.actor.orgId, { id: ap.ticket_id });
    const allowed = ap.approver_id === ctx.actor.id || (!!ap.role && hasRole(ctx.actor, ap.role));
    if (!allowed || isRequesterOf(ctx.actor, t)) {
      denied.id = ap.id;
      denied.reason = isRequesterOf(ctx.actor, t) ? 'self_approval' : 'not_approver';
      throw forbidden(isRequesterOf(ctx.actor, t) ? 'Kendi talebinizi onaylayamazsınız (görev ayrılığı).' : 'Bu onay size atanmamış.');
    }
    if (ap.scope_version !== t.scope_version) throw conflict('Talebin kapsamı değişti; bu onay geçersiz.');
    if ((decision === 'reject' || decision === 'info') && !reason?.trim()) throw bad('Gerekçe yazın.');
    const status = decision === 'approve' ? 'approved' : decision === 'reject' ? 'rejected' : 'info_requested';
    const done = await q.query('update approvals set status = $2, decided_by = $3, decided_at = $4, reason = $5 where id = $1 and status = $6 returning id', [
      ap.id,
      status,
      ctx.actor.id,
      ctx.now,
      reason?.trim() || null,
      'pending',
    ]);
    if (!done.length) throw conflict('Bu onay zaten karara bağlanmış.');
    await audit(q, ctx, { action: `approval.${decision}`, objectType: 'approval', objectId: ap.id, reason, data: { ticket: t.number, step: ap.label, scope_version: ap.scope_version } });

    if (decision === 'approve') {
      await event(q, ctx, t.id, 'approval.approved', `${ap.label}: ${ctx.actor.name} onayladı.`, true);
      const [next] = await q.query<{ id: string; label: string; approver_id: string | null; role: string | null }>(
        "select id, label, approver_id, role from approvals where ticket_id = $1 and status = 'waiting' order by seq limit 1",
        [t.id],
      );
      if (next) {
        await q.query("update approvals set status = 'pending', activated_at = $2 where id = $1", [next.id, ctx.now]);
        const who = next.approver_id ? await userName(q, next.approver_id) : ROLE_LABELS[next.role ?? ''] ?? 'yetkili';
        await event(q, ctx, t.id, 'approval.requested', `${next.label} bekleniyor: ${who}.`, true);
      } else {
        await activateExecution(q, ctx, t, true);
      }
    } else if (decision === 'reject') {
      await q.query("update approvals set status = 'skipped' where ticket_id = $1 and status = 'waiting'", [t.id]);
      await setStatus(q, ctx, t, 'rejected', { waiting: null });
      await event(q, ctx, t.id, 'approval.rejected', `${ap.label}: ${ctx.actor.name} reddetti. Gerekçe: ${reason}`, true);
    } else {
      await setStatus(q, ctx, t, 'waiting_requester', { waiting: reason });
      await event(q, ctx, t.id, 'approval.info', `${ctx.actor.name} bilgi istedi: ${reason}`, true);
    }
  });
}

// ---- iş emirleri ------------------------------------------------------------------------------

async function getWorkOrder(q: Queryable, orgId: string, woId: string) {
  const [w] = await q.query<WorkOrderRow>('select * from work_orders where id = $1 and org_id = $2', [woId, orgId]);
  if (!w) throw notFound('İş emri bulunamadı.');
  return w;
}

function assertTeam(a: Actor, teamIdValue: string) {
  if (!inTeam(a, teamIdValue) && !hasRole(a, 'admin')) throw forbidden('Bu iş emri ekibinize ait değil.');
}

export type WoAction =
  | { action: 'start' }
  | { action: 'assign'; userId: string }
  | { action: 'wait'; reason: string }
  | { action: 'complete'; outputs?: Record<string, unknown>; note?: string }
  | { action: 'fail'; reason: string };

export async function workOrderAction(db: Db, ctx: Ctx, woId: string, cmd: WoAction) {
  return db.tx(async (q) => {
    const w = await getWorkOrder(q, ctx.actor.orgId, woId);
    assertTeam(ctx.actor, w.team_id);
    const t = await getTicket(q, ctx.actor.orgId, { id: w.ticket_id });
    if (!OPEN_STATUSES.includes(t.status)) throw conflict('Talep kapalı.');
    const team = await teamName(q, w.team_id);
    switch (cmd.action) {
      case 'start': {
        const r = await q.query("update work_orders set status = 'in_progress', assignee_id = coalesce(assignee_id, $2), started_at = $3, waiting_reason = null where id = $1 and status = 'ready' returning id", [
          w.id,
          ctx.actor.id,
          ctx.now,
        ]);
        if (!r.length) throw conflict('İş emri başlatılabilir durumda değil.');
        await event(q, ctx, t.id, 'wo.started', `${team}: "${w.title}" işine başlandı.`, true, { wo: w.number });
        if (!t.first_response_at) await q.query('update tickets set first_response_at = $2 where id = $1', [t.id, ctx.now]);
        break;
      }
      case 'assign': {
        const [m] = await q.query('select 1 from team_members where team_id = $1 and user_id = $2', [w.team_id, cmd.userId]);
        if (!m) throw bad('Atanacak kişi bu ekipte değil.');
        await q.query('update work_orders set assignee_id = $2 where id = $1', [w.id, cmd.userId]);
        await event(q, ctx, t.id, 'wo.assigned', `İE-${w.number} ${await userName(q, cmd.userId)} kişisine atandı.`, false);
        break;
      }
      case 'wait': {
        if (!cmd.reason?.trim()) throw bad('Bekleme nedenini yazın.');
        await q.query("update work_orders set waiting_reason = $2 where id = $1 and status in ('ready','in_progress')", [w.id, cmd.reason.trim().slice(0, 300)]);
        await event(q, ctx, t.id, 'wo.waiting', `${team} bekliyor: ${cmd.reason.trim()}`, true, { wo: w.number });
        break;
      }
      case 'complete': {
        const outputs: Record<string, unknown> = {};
        for (const o of w.output_spec) {
          const v = cmd.outputs?.[o.key];
          if (v === undefined || v === '') throw bad(`"${o.label}" çıktısı zorunlu.`);
          outputs[o.key] = o.type === 'number' ? Number(v) : String(v).slice(0, 200);
          if (o.type === 'number' && !Number.isFinite(outputs[o.key])) throw bad(`"${o.label}" sayı olmalı.`);
        }
        const r = await q.query(
          "update work_orders set status = 'done', outputs = $2::jsonb, result = $3, completed_at = $4, waiting_reason = null, assignee_id = coalesce(assignee_id, $5) where id = $1 and status in ('ready','in_progress') returning id",
          [w.id, JSON.stringify(outputs), cmd.note?.slice(0, 2000) ?? null, ctx.now, ctx.actor.id],
        );
        if (!r.length) throw conflict('İş emri tamamlanabilir durumda değil (yeniden denemede aynı iş iki kez işlenmez).');
        const step = t.type_snapshot.spec.plan.find((p) => p.key === w.plan_key);
        const outText = Object.values(outputs).length ? ` (${Object.values(outputs).join(', ')})` : '';
        await event(q, ctx, t.id, 'wo.done', `${step?.done ?? `${team}: "${w.title}" tamamlandı`}${outText}.`, true, { wo: w.number, outputs });
        await audit(q, ctx, { action: 'work_order.complete', objectType: 'work_order', objectId: w.id, data: { number: w.number, ticket: t.number } });
        if (t.type_snapshot.spec.asset?.fromStep === w.plan_key) await upsertAsset(q, ctx, t, { ...w.inputs, ...outputs });
        await unblockDependents(q, ctx, t, w, outputs);
        await notifyLinked(q, ctx, w, `Ortak iş tamamlandı: İE-${w.number} ${w.title}.`);
        await progress(q, ctx, t.id);
        break;
      }
      case 'fail': {
        // Ör. test başarısız: bağlı olduğu iş(ler) yeniden açılır, bu iş tekrar bekler.
        if (!cmd.reason?.trim()) throw bad('Gerekçe yazın.');
        if (!w.depends_on.length) throw bad('Bu iş emrinin yeniden açılacak önceki adımı yok.');
        const r = await q.query("update work_orders set status = 'blocked', attempts = attempts + 1, waiting_reason = $2, ready_at = null where id = $1 and status in ('ready','in_progress') returning id", [
          w.id,
          cmd.reason.trim().slice(0, 300),
        ]);
        if (!r.length) throw conflict('İş emri bu durumda geri çevrilemez.');
        await q.query("update work_orders set status = 'ready', completed_at = null, ready_at = $2, waiting_reason = $3 where id = any($1::text[])", [w.depends_on, ctx.now, `Yeniden açıldı: ${cmd.reason.trim().slice(0, 200)}`]);
        await event(q, ctx, t.id, 'wo.failed', `${team}: "${w.title}" başarısız, önceki adım yeniden açıldı. ${cmd.reason.trim()}`, true, { wo: w.number });
        break;
      }
    }
  });
}

async function unblockDependents(q: Queryable, ctx: Ctx, t: TicketRow, w: WorkOrderRow, outputs: Record<string, unknown>) {
  const deps = await q.query<WorkOrderRow>("select * from work_orders where ticket_id = $1 and status = 'blocked' and $2 = any(depends_on)", [t.id, w.id]);
  for (const d of deps) {
    const pre = await q.query<{ status: string; outputs: Record<string, unknown> }>('select status, outputs from work_orders where id = any($1::text[])', [d.depends_on]);
    // Önceki adımın çıktısı (VM kimliği, IP) sonraki ekibin emrine otomatik yazılır.
    const inputs = Object.assign({}, d.inputs, ...pre.map((p) => p.outputs), outputs);
    if (pre.every((p) => p.status === 'done')) {
      await q.query("update work_orders set status = 'ready', ready_at = $2, inputs = $3::jsonb where id = $1 and status = 'blocked'", [d.id, ctx.now, JSON.stringify(inputs)]);
    } else {
      await q.query('update work_orders set inputs = $2::jsonb where id = $1', [d.id, JSON.stringify(inputs)]);
    }
  }
}

async function notifyLinked(q: Queryable, ctx: Ctx, w: WorkOrderRow, summary: string) {
  const linked = await q.query<{ ticket_id: string }>('select ticket_id from ticket_links where work_order_id = $1', [w.id]);
  for (const l of linked) {
    await event(q, ctx, l.ticket_id, 'link.progress', summary, true, { wo: w.number });
    await progress(q, ctx, l.ticket_id);
  }
}

/** Talebin genel durumunu iş emirleri ve kontrollere göre ilerletir. */
export async function progress(q: Queryable, ctx: Ctx, ticketId: string) {
  const t = await getTicket(q, ctx.actor.orgId, { id: ticketId });
  if (!['in_progress', 'validating'].includes(t.status)) return;
  const wos = await q.query<{ status: string }>(
    'select status from work_orders where ticket_id = $1 union all select w.status from ticket_links l join work_orders w on w.id = l.work_order_id where l.ticket_id = $1',
    [t.id],
  );
  if (wos.some((w) => !['done', 'cancelled'].includes(w.status))) {
    if (t.status !== 'in_progress') await setStatus(q, ctx, t, 'in_progress');
    return;
  }
  const open = await q.query<{ label: string; expected: string; team_id: string }>("select label, expected, team_id from controls where ticket_id = $1 and status in ('pending','failed')", [t.id]);
  if (open.length) {
    const reason = `${await teamName(q, open[0]!.team_id)}: ${open.map((c) => c.expected).join(', ')}`;
    if (t.status !== 'validating') {
      await setStatus(q, ctx, t, 'validating', { waiting: reason });
      await event(q, ctx, t.id, 'validation.started', `Teknik işler bitti. Zorunlu kontroller bekleniyor: ${open.map((c) => c.label).join(', ')}.`, true);
    } else {
      await q.query('update tickets set waiting_reason = $2, updated_at = $3 where id = $1', [t.id, reason, ctx.now]);
    }
    return;
  }
  await setStatus(q, ctx, t, 'resolved');
  const spec = t.type_snapshot.spec;
  if (spec.asset?.kind === 'retire' && typeof t.fields.asset_id === 'string') {
    await q.query("update assets set status = 'retired', retired_at = $3 where id = $1 and org_id = $2", [t.fields.asset_id, t.org_id, ctx.now]);
  }
  const waived = (await q.query<{ n: number }>("select count(*)::int as n from controls where ticket_id = $1 and status = 'waived'", [t.id]))[0]?.n ?? 0;
  await event(q, ctx, t.id, 'delivered', waived ? `Teslim edildi (${waived} kontrol istisnayla).` : 'Teslim edildi. Zorunlu kontrollerin kanıtı tamam.', true);
}

// ---- kontroller ve varlık gözlemi -------------------------------------------------------------

export async function observeControl(db: Db, ctx: Ctx, controlId: string, input: { status: 'passed' | 'failed' | 'waived'; observed?: string; source?: string; evidence?: string }) {
  return db.tx(async (q) => {
    const [c] = await q.query<{ id: string; ticket_id: string; team_id: string; label: string; status: string }>('select * from controls where id = $1 and org_id = $2', [controlId, ctx.actor.orgId]);
    if (!c) throw notFound('Kontrol bulunamadı.');
    assertTeam(ctx.actor, c.team_id);
    if (input.status === 'waived' && !(hasRole(ctx.actor, 'ciso') || hasRole(ctx.actor, 'admin'))) throw forbidden('İstisnayı yalnız bilgi güvenliği yöneticisi verebilir.');
    if (input.status === 'waived' && !input.evidence?.trim()) throw bad('İstisna gerekçesi zorunlu.');
    await q.query('update controls set status = $2, observed = $3, source = $4, evidence = $5, checked_at = $6, checked_by = $7 where id = $1', [
      c.id,
      input.status,
      input.observed?.slice(0, 300) ?? null,
      input.source?.slice(0, 120) ?? 'Manuel kanıt',
      input.evidence?.slice(0, 2000) ?? null,
      ctx.now,
      ctx.actor.id,
    ]);
    const word = input.status === 'passed' ? 'doğrulandı' : input.status === 'failed' ? 'başarısız' : 'istisnayla geçildi';
    await event(q, ctx, c.ticket_id, 'control.' + input.status, `${c.label} ${word}${input.observed ? ` (${input.observed})` : ''}. Kaynak: ${input.source ?? 'Manuel kanıt'}.`, true);
    await audit(q, ctx, { action: 'control.' + input.status, objectType: 'control', objectId: c.id, data: { source: input.source ?? 'manual' } });
    await progress(q, ctx, c.ticket_id);
  });
}

async function upsertAsset(q: Queryable, ctx: Ctx, t: TicketRow, outputs: Record<string, unknown>) {
  const a = t.type_snapshot.spec.asset!;
  if (a.kind === 'retire') return;
  const approved: Record<string, unknown> = {};
  for (const [k, f] of Object.entries(a.approved)) if (t.fields[f] !== undefined) approved[k] = t.fields[f];
  const observed: Record<string, unknown> = {};
  for (const [k, o] of Object.entries(a.observed)) if (outputs[o] !== undefined) observed[k] = outputs[o];
  const name = String(outputs[a.nameFrom] ?? t.fields[a.nameFrom] ?? t.title).slice(0, 120);
  const count = (await q.query<{ n: number }>('select count(*)::int as n from assets where org_id = $1', [t.org_id]))[0]!.n;
  const code = `VR-${String(count + 1).padStart(4, '0')}`;
  const assetId = id();
  await q.query(
    `insert into assets (id, org_id, code, name, kind, environment, hostname, ip, service, owner_id, team_id, origin_ticket_id, external_id, approved, observed, observed_at, observed_source, expires_at, created_at)
     values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14::jsonb,$15::jsonb,$16,$17,$18,$16)`,
    [assetId, t.org_id, code, name, a.kind, a.environmentFrom ? String(t.fields[a.environmentFrom] ?? '') || null : null, (outputs.hostname as string) ?? null, (outputs.ip as string) ?? null,
      (t.fields.project as string) ?? (t.fields.service as string) ?? null, (t.fields.service_owner as string) ?? t.requester_id, await teamId(q, t.org_id, a.team), t.id,
      (outputs.vm_id as string) ?? (outputs.rule_ref as string) ?? (outputs.account as string) ?? null, JSON.stringify(approved), JSON.stringify(observed), ctx.now,
      Object.keys(observed).length ? 'İş emri çıktısı' : null, t.expires_at],
  );
  await q.query('update controls set asset_id = $2 where ticket_id = $1', [t.id, assetId]);
  await event(q, ctx, t.id, 'asset.created', `Varlık kaydı oluştu: ${code} ${name}.`, true, { asset: assetId });
}

/** Bağlayıcıdan gelen gözlem (MVP'de simülasyon): onaylanan ile gözlenen fark incelemeye düşer. */
export async function observeAsset(db: Db, ctx: Ctx, assetId: string, observed: Record<string, unknown>, source: string) {
  return db.tx(async (q) => {
    const [a] = await q.query<{ id: string; team_id: string; observed: Record<string, unknown>; origin_ticket_id: string | null; code: string }>('select * from assets where id = $1 and org_id = $2', [
      assetId,
      ctx.actor.orgId,
    ]);
    if (!a) throw notFound('Varlık bulunamadı.');
    assertTeam(ctx.actor, a.team_id);
    const merged = { ...a.observed, ...observed };
    await q.query('update assets set observed = $2::jsonb, observed_at = $3, observed_source = $4 where id = $1', [a.id, JSON.stringify(merged), ctx.now, source.slice(0, 120)]);
    if (a.origin_ticket_id) await event(q, ctx, a.origin_ticket_id, 'asset.observed', `${a.code} için yeni gözlem (${source}): ${Object.entries(observed).map(([k, v]) => `${k}=${v}`).join(', ')}.`, false);
    await audit(q, ctx, { action: 'asset.observe', objectType: 'asset', objectId: a.id, data: { source } });
  });
}

// ---- talep eylemleri --------------------------------------------------------------------------

export type TicketAction =
  | { action: 'claim' }
  | { action: 'assign'; userId: string }
  | { action: 'transfer'; teamKey: string; reason: string; misroute?: boolean }
  | { action: 'resolve'; reply: string }
  | { action: 'accept' }
  | { action: 'reopen'; reason: string }
  | { action: 'cancel'; reason: string }
  | { action: 'change_scope'; fields: Record<string, unknown>; reason: string }
  | { action: 'link_work'; workOrderNumber: number };

export async function ticketAction(db: Db, ctx: Ctx, number: number, cmd: TicketAction) {
  return db.tx(async (q) => {
    const t = await getTicket(q, ctx.actor.orgId, { number });
    const view = await canView(q, ctx.actor, t);
    if (!view) throw notFound('Talep bulunamadı.');
    const owner = inTeam(ctx.actor, t.owner_team_id) || hasRole(ctx.actor, 'admin');
    const requester = isRequesterOf(ctx.actor, t);
    const need = (ok: boolean, msg?: string) => {
      if (!ok) throw forbidden(msg);
    };
    switch (cmd.action) {
      case 'claim':
        need(owner, 'Yalnız sahip ekip üstlenebilir.');
        if (!OPEN_STATUSES.includes(t.status)) throw conflict('Talep kapalı.');
        await q.query('update tickets set assignee_id = $2, first_response_at = coalesce(first_response_at, $3), updated_at = $3 where id = $1', [t.id, ctx.actor.id, ctx.now]);
        await event(q, ctx, t.id, 'assigned', `${ctx.actor.name} talebi üstlendi.`, true);
        break;
      case 'assign': {
        need(owner);
        const [m] = await q.query('select 1 from team_members where team_id = $1 and user_id = $2', [t.owner_team_id, cmd.userId]);
        if (!m) throw bad('Atanacak kişi sahip ekipte değil.');
        await q.query('update tickets set assignee_id = $2, updated_at = $3 where id = $1', [t.id, cmd.userId, ctx.now]);
        await event(q, ctx, t.id, 'assigned', `Talep ${await userName(q, cmd.userId)} kişisine atandı.`, false);
        break;
      }
      case 'transfer': {
        need(owner);
        if (!cmd.reason?.trim()) throw bad('Devir gerekçesi zorunlu.');
        const to = await teamId(q, t.org_id, cmd.teamKey);
        if (to === t.owner_team_id) throw bad('Talep zaten bu ekipte.');
        await q.query('update tickets set owner_team_id = $2, assignee_id = null, reassign_count = reassign_count + 1, misroute_count = misroute_count + $3, updated_at = $4 where id = $1', [
          t.id,
          to,
          cmd.misroute ? 1 : 0,
          ctx.now,
        ]);
        await event(q, ctx, t.id, 'transferred', `Talep ${await teamName(q, to)} ekibine devredildi. Gerekçe: ${cmd.reason.trim()}`, true, { misroute: !!cmd.misroute });
        await audit(q, ctx, { action: 'ticket.transfer', objectType: 'ticket', objectId: t.id, reason: cmd.reason, data: { misroute: !!cmd.misroute } });
        break;
      }
      case 'resolve': {
        need(owner, 'Yalnız sahip ekip çözebilir.');
        if (!['new', 'in_progress'].includes(t.status)) throw conflict('Talep bu durumda çözülemez.');
        const open = await q.query("select 1 from work_orders where ticket_id = $1 and status not in ('done','cancelled')", [t.id]);
        if (open.length) throw conflict('Açık iş emirleri var.');
        if (!cmd.reply?.trim()) throw bad('Talep sahibine yanıt yazın.');
        await addComment(q, ctx, t, cmd.reply, 'public');
        await setStatus(q, ctx, t, 'resolved');
        await event(q, ctx, t.id, 'resolved', `${ctx.actor.name} talebi çözdü.`, true);
        break;
      }
      case 'accept':
        need(requester, 'Teslimi yalnız talep sahibi kabul eder.');
        if (t.status !== 'resolved') throw conflict('Talep henüz çözülmedi.');
        await setStatus(q, ctx, t, 'closed');
        await event(q, ctx, t.id, 'closed', `${ctx.actor.name} teslimi kabul etti.`, true);
        break;
      case 'reopen': {
        need(requester || owner);
        if (t.status !== 'resolved') throw conflict('Yalnız çözülmüş talep yeniden açılır.');
        if (!cmd.reason?.trim()) throw bad('Gerekçe yazın.');
        const wos = await q.query('select 1 from work_orders where ticket_id = $1', [t.id]);
        await setStatus(q, ctx, t, wos.length ? 'in_progress' : 'new');
        await event(q, ctx, t.id, 'reopened', `${ctx.actor.name} talebi yeniden açtı: ${cmd.reason.trim()}`, true);
        break;
      }
      case 'cancel':
        need(requester, 'Talebi yalnız sahibi iptal edebilir.');
        if (!['new', 'awaiting_approval', 'waiting_requester'].includes(t.status)) throw conflict('Yürütmedeki talep iptal edilemez; sahip ekiple görüşün.');
        await q.query("update approvals set status = 'skipped' where ticket_id = $1 and status in ('waiting','pending','info_requested')", [t.id]);
        await setStatus(q, ctx, t, 'cancelled');
        await event(q, ctx, t.id, 'cancelled', `${ctx.actor.name} talebi iptal etti: ${cmd.reason?.trim() || 'gerekçe yok'}`, true);
        break;
      case 'change_scope': {
        need(requester, 'Kapsamı talep sahibi değiştirir.');
        if (!['awaiting_approval', 'waiting_requester'].includes(t.status)) throw conflict('Kapsam yalnız onay aşamasında değişebilir; yürütmedeki talep için yeni talep açın.');
        if (!cmd.reason?.trim()) throw bad('Değişiklik gerekçesi zorunlu.');
        const spec = t.type_snapshot.spec;
        const fields = validateFields(spec, { ...t.fields, ...cmd.fields });
        const version = t.scope_version + 1;
        await q.query('update tickets set fields = $2::jsonb, scope_version = $3, updated_at = $4 where id = $1', [t.id, JSON.stringify(fields), version, ctx.now]);
        await q.query('insert into ticket_scopes (ticket_id, version, fields, reason, created_by, created_at) values ($1,$2,$3::jsonb,$4,$5,$6)', [
          t.id,
          version,
          JSON.stringify(scopeOf(spec, fields)),
          cmd.reason.trim(),
          ctx.actor.id,
          ctx.now,
        ]);
        // Esaslı değişiklik ilgili onayı yeniler: eski kararlar saklanır ama geçersiz sayılır.
        await q.query("update approvals set status = 'superseded' where ticket_id = $1 and status in ('approved','pending','waiting','info_requested')", [t.id]);
        t.fields = fields;
        t.scope_version = version;
        await event(q, ctx, t.id, 'scope.changed', `Kapsam ${version}. sürüme güncellendi; onaylar yenileniyor. Gerekçe: ${cmd.reason.trim()}`, true);
        await createApprovals(q, ctx, t, spec, version);
        await setStatus(q, ctx, t, 'awaiting_approval');
        await audit(q, ctx, { action: 'ticket.scope_change', objectType: 'ticket', objectId: t.id, data: { version } });
        break;
      }
      case 'link_work': {
        need(owner || view === 'staff', 'Ortak işe bağlamayı ekip yapar.');
        const [w] = await q.query<{ id: string; ticket_id: string; title: string; number: number }>('select id, ticket_id, title, number from work_orders where org_id = $1 and number = $2', [
          t.org_id,
          cmd.workOrderNumber,
        ]);
        if (!w) throw notFound('İş emri bulunamadı.');
        if (w.ticket_id === t.id) throw bad('İş emri zaten bu talebin.');
        const [same] = await q.query<{ plan_key: string }>('select plan_key from work_orders where id = $1', [w.id]);
        await q.query('insert into ticket_links (ticket_id, work_order_id, created_by, created_at) values ($1,$2,$3,$4) on conflict do nothing', [t.id, w.id, ctx.actor.id, ctx.now]);
        // Çoğaltmadan ilişkilendirme: bu talebin aynı teknik işi ve ona bağlı başlamamış adımları iptal edilir; iş bir kez yapılır.
        const own = await q.query<{ id: string; plan_key: string; depends_on: string[]; status: string }>('select id, plan_key, depends_on, status from work_orders where ticket_id = $1', [t.id]);
        const cancel = new Set(own.filter((o) => o.plan_key === same?.plan_key && ['ready', 'blocked'].includes(o.status)).map((o) => o.id));
        let grew = true;
        while (grew) {
          grew = false;
          for (const o of own) if (!cancel.has(o.id) && ['ready', 'blocked'].includes(o.status) && o.depends_on.some((d) => cancel.has(d))) (cancel.add(o.id), (grew = true));
        }
        if (cancel.size) await q.query("update work_orders set status = 'cancelled', waiting_reason = $2 where id = any($1::text[])", [[...cancel], `Ortak işe bağlandı: İE-${w.number}`]);
        await event(q, ctx, t.id, 'linked', `Ortak işe bağlandı: İE-${w.number} ${w.title}. İletişim bu talepte ayrı kalır.`, true);
        await progress(q, ctx, t.id);
        break;
      }
    }
  });
}

export async function addComment(q: Queryable, ctx: Ctx, t: TicketRow, body: string, visibility: 'public' | 'internal') {
  const text = body.trim();
  if (!text) throw bad('Yorum boş olamaz.');
  await q.query('insert into comments (id, org_id, ticket_id, author_id, visibility, body, created_at) values ($1,$2,$3,$4,$5,$6,$7)', [
    id(),
    t.org_id,
    t.id,
    ctx.actor.id,
    visibility,
    text.slice(0, 8000),
    ctx.now,
  ]);
  await q.query('update tickets set updated_at = $2 where id = $1', [t.id, ctx.now]);
}

export async function comment(db: Db, ctx: Ctx, number: number, body: string, visibility: 'public' | 'internal') {
  return db.tx(async (q) => {
    const t = await getTicket(q, ctx.actor.orgId, { number });
    const view = await canView(q, ctx.actor, t);
    if (!view) throw notFound('Talep bulunamadı.');
    if (visibility === 'internal' && view !== 'staff') throw forbidden('Dahili notu yalnız ekipler yazar.');
    if (hasRole(ctx.actor, 'auditor') && !inTeam(ctx.actor, t.owner_team_id) && !isRequesterOf(ctx.actor, t)) throw forbidden('Denetçi yalnız okur.');
    await addComment(q, ctx, t, body, visibility);
    if (visibility === 'public' && view === 'staff' && !t.first_response_at) await q.query('update tickets set first_response_at = $2 where id = $1', [t.id, ctx.now]);
    // Talep sahibi istenen bilgiyi verince onay kaldığı yerden sürer.
    if (t.status === 'waiting_requester' && isRequesterOf(ctx.actor, t) && visibility === 'public') {
      await q.query("update approvals set status = 'pending', activated_at = $2 where ticket_id = $1 and status = 'info_requested'", [t.id, ctx.now]);
      await setStatus(q, ctx, t, 'awaiting_approval');
      await event(q, ctx, t.id, 'info.provided', `${ctx.actor.name} istenen bilgiyi verdi; onay yeniden bekleniyor.`, true);
    }
  });
}

// ---- yaşam sonu: yenileme ve kaldırma ---------------------------------------------------------

export async function obligationAction(db: Db, ctx: Ctx, assetId: string, cmd: { action: 'remove' } | { action: 'renew'; until: string; reason: string }) {
  return db.tx(async (q) => {
    const [a] = await q.query<{ id: string; code: string; name: string; kind: string; owner_id: string | null; team_id: string; origin_ticket_id: string | null; status: string; followup_ticket_id: string | null }>(
      'select * from assets where id = $1 and org_id = $2',
      [assetId, ctx.actor.orgId],
    );
    if (!a) throw notFound('Varlık bulunamadı.');
    const allowed = a.owner_id === ctx.actor.id || inTeam(ctx.actor, a.team_id) || hasRole(ctx.actor, 'admin');
    if (!allowed) throw forbidden('Bu yükümlülük size ya da ekibinize ait değil.');
    if (a.status !== 'active') throw conflict('Varlık aktif değil.');
    if (cmd.action === 'remove') {
      return createRemoval(q, ctx, a);
    }
    if (!a.origin_ticket_id) throw bad('İlk talep bulunamadığı için yenileme açılamaz.');
    const origin = await getTicket(q, ctx.actor.orgId, { id: a.origin_ticket_id });
    const until = cmd.until;
    const expiresField = origin.type_snapshot.spec.asset?.expiresFrom;
    if (!expiresField) throw bad('Bu varlık süreli değil.');
    // Uzatma yeni bir karardır: aynı katalog kalemiyle yeni talep açılır ve onaydan geçer.
    const t = await createTicket(q, ctx, {
      typeKey: origin.type_snapshot.key,
      fields: { ...origin.fields, [expiresField]: until },
      title: `Uzatma: ${a.code} ${a.name}`,
      description: cmd.reason,
      followupOf: origin.id,
    });
    await q.query('update assets set followup_ticket_id = $2 where id = $1', [a.id, t.id]);
    return t;
  });
}

export async function createRemoval(q: Queryable, ctx: Ctx, a: { id: string; code: string; name: string; team_id: string; origin_ticket_id: string | null }) {
  const [team] = await q.query<{ key: string }>('select key from teams where id = $1', [a.team_id]);
  const t = await createTicket(q, ctx, {
    typeKey: 'lifecycle-removal',
    fields: { asset_id: a.id, asset_label: `${a.code} ${a.name}`, team_key: team?.key ?? 'triage' },
    title: `Süre sonu kaldırma: ${a.code} ${a.name}`,
    source: 'system',
    followupOf: a.origin_ticket_id ?? undefined,
  });
  // Kaldırma işi varlığın ekibine gider.
  await q.query("update work_orders set team_id = $2 where ticket_id = $1 and plan_key = 'remove'", [t.id, a.team_id]);
  await q.query('update tickets set owner_team_id = $2 where id = $1', [t.id, a.team_id]);
  await q.query('update assets set followup_ticket_id = $2 where id = $1', [a.id, t.id]);
  return t;
}

/** Zamanlayıcı: süresi dolan geçici kaynak için takip işi bir kez açılır (BUS-05: tekil etki). */
export async function sweepExpired(db: Db, ctx: Ctx) {
  const due = await db.query<{ id: string; code: string; name: string; team_id: string; origin_ticket_id: string | null }>(
    `select id, code, name, team_id, origin_ticket_id from assets
     where org_id = $1 and status = 'active' and expires_at is not null and expires_at < $2 and followup_ticket_id is null and kind = any($3::text[])`,
    [ctx.actor.orgId, ctx.now, TEMP_KINDS],
  );
  let opened = 0;
  for (const a of due) {
    await db.tx(async (q) => {
      const [still] = await q.query("select 1 from assets where id = $1 and followup_ticket_id is null and status = 'active'", [a.id]);
      if (!still) return;
      await createRemoval(q, ctx, a);
      opened++;
    });
  }
  return opened;
}

export function errorShape(e: unknown) {
  if (e instanceof AppError) return { status: e.status, body: { error: e.code, message: e.message } };
  return null;
}
