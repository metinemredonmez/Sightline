import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { timingSafeEqual } from 'node:crypto';
import { z } from 'zod';
import { PRODUCT_NAME, type Config } from './config.ts';
import type { Db } from './db/index.ts';
import { audit, loadActor, type Actor } from './domain/context.ts';
import { generateTotpSecret, otpauthUri, verifyTotp } from './lib/totp.ts';
import { AppError, sha256, token, verifyPassword } from './lib/util.ts';
import { USERS } from './seed/catalog.ts';

declare module 'fastify' {
  interface FastifyRequest {
    actor?: Actor;
    sessionId?: string;
    mfaPending?: boolean;
    clientIp: string;
  }
}

const ACCOUNT_LIMIT = 5;
const IP_LIMIT = 30;
const WINDOW_MS = 15 * 60_000;
const LOCK_MS = 15 * 60_000;

/** İstemci IP'si: yalnız BFF'nin paylaşılan sırla gönderdiği başlığa güvenilir; aksi hâlde soket adresi (NET, XFF sahteciliği). */
export function clientIp(req: FastifyRequest, cfg: Config): string {
  const t = req.headers['x-internal-token'];
  const claimed = req.headers['x-client-ip'];
  if (typeof t === 'string' && typeof claimed === 'string' && t.length === cfg.internalToken.length && timingSafeEqual(Buffer.from(t), Buffer.from(cfg.internalToken))) {
    return claimed.slice(0, 64);
  }
  return req.ip;
}

async function lockedUntil(db: Db, key: string, now: Date): Promise<Date | null> {
  const [r] = await db.query<{ locked_until: Date | null }>('select locked_until from login_attempts where key = $1', [key]);
  return r?.locked_until && r.locked_until > now ? r.locked_until : null;
}

/** AUT-02: hesap ve kaynak sayaçları ortak ve atomik (veritabanında); kilit geçicidir, kalıcı kilitlemeye izin vermez. */
async function recordFailure(db: Db, key: string, limit: number, now: Date) {
  await db.query(
    `insert into login_attempts (key, failures, window_start) values ($1, 1, $2)
     on conflict (key) do update set
       failures = case when login_attempts.window_start < $3 then 1 else login_attempts.failures + 1 end,
       window_start = case when login_attempts.window_start < $3 then $2 else login_attempts.window_start end,
       locked_until = case when (case when login_attempts.window_start < $3 then 1 else login_attempts.failures + 1 end) >= $4 then $5 else login_attempts.locked_until end`,
    [key, now, new Date(now.getTime() - WINDOW_MS), limit, new Date(now.getTime() + LOCK_MS)],
  );
}

async function createSession(db: Db, cfg: Config, userId: string, orgId: string, req: FastifyRequest, mfaPending: boolean) {
  const raw = 'sls_' + token(32);
  await db.query('insert into sessions (id, user_id, org_id, mfa_pending, expires_at, ip, user_agent) values ($1,$2,$3,$4,$5,$6,$7)', [
    sha256(raw),
    userId,
    orgId,
    mfaPending,
    new Date(Date.now() + cfg.SESSION_HOURS * 3600_000),
    req.clientIp,
    String(req.headers['user-agent'] ?? '').slice(0, 200),
  ]);
  return raw;
}

export async function revokeUserSessions(db: Db, userId: string) {
  await db.query('update sessions set revoked_at = now() where user_id = $1 and revoked_at is null', [userId]);
}

/** Her istekte: oturum belirteci (yalnız Authorization: Bearer; çerez API'ye gelmez, SES-01) ve güncel kullanıcı durumu. */
export function authHook(db: Db, cfg: Config) {
  return async (req: FastifyRequest) => {
    req.clientIp = clientIp(req, cfg);
    const h = req.headers.authorization;
    if (!h?.startsWith('Bearer sls_')) return;
    const [s] = await db.query<{ id: string; user_id: string; mfa_pending: boolean; expires_at: Date; revoked_at: Date | null; last_seen_at: Date }>(
      'select id, user_id, mfa_pending, expires_at, revoked_at, last_seen_at from sessions where id = $1',
      [sha256(h.slice(7))],
    );
    if (!s || s.revoked_at || s.expires_at < new Date()) return;
    const actor = await loadActor(db, s.user_id);
    if (!actor) return;
    req.actor = actor;
    req.sessionId = s.id;
    req.mfaPending = s.mfa_pending;
    if (Date.now() - +s.last_seen_at > 60_000) await db.query('update sessions set last_seen_at = now() where id = $1', [s.id]);
  };
}

export function requireActor(req: FastifyRequest, opts: { allowMfaPending?: boolean } = {}): Actor {
  if (!req.actor) throw new AppError(401, 'unauthenticated', 'Oturum açmanız gerekiyor.');
  if (req.mfaPending && !opts.allowMfaPending) throw new AppError(401, 'mfa_required', 'İki adımlı doğrulama gerekiyor.');
  return req.actor;
}

const Login = z.object({ email: z.string().email().max(200), password: z.string().min(1).max(200) });

export function authRoutes(app: FastifyInstance, db: Db, cfg: Config) {
  const ctxOf = (req: FastifyRequest, actor?: Pick<Actor, "id" | "orgId" | "name"> | null) => ({ now: new Date(), requestId: req.id, ip: req.clientIp, actor: actor ?? null });

  const finishLogin = async (req: FastifyRequest, reply: FastifyReply, userId: string, orgId: string, mfa: boolean) => {
    const sessionToken = await createSession(db, cfg, userId, orgId, req, mfa);
    return reply.send({ token: sessionToken, mfaRequired: mfa });
  };

  app.post('/auth/login', async (req, reply) => {
    const body = Login.safeParse(req.body);
    if (!body.success) throw new AppError(400, 'bad_request', 'E-posta ve parola gerekli.');
    const email = body.data.email.toLowerCase();
    const now = new Date();
    const keys = { acct: 'acct:' + sha256(email), ip: 'ip:' + req.clientIp };
    if ((await lockedUntil(db, keys.acct, now)) || (await lockedUntil(db, keys.ip, now))) {
      await audit(db, { ...ctxOf(req), orgId: undefined }, { action: 'auth.login', outcome: 'denied', reason: 'rate_limited' });
      throw new AppError(429, 'rate_limited', 'Çok fazla başarısız deneme. Biraz sonra tekrar deneyin.');
    }
    const [u] = await db.query<{ id: string; org_id: string; password_hash: string | null; active: boolean; is_service: boolean; totp_enabled: boolean; name: string }>(
      'select id, org_id, password_hash, active, is_service, totp_enabled, name from users where email = $1',
      [email],
    );
    const ok = await verifyPassword(body.data.password, u?.password_hash);
    if (!u || !ok || !u.active || u.is_service) {
      await recordFailure(db, keys.acct, ACCOUNT_LIMIT, now);
      await recordFailure(db, keys.ip, IP_LIMIT, now);
      await audit(db, { ...ctxOf(req), orgId: u?.org_id }, { action: 'auth.login', outcome: 'failed', objectType: 'user', objectId: u?.id, reason: 'bad_credentials' });
      // Kullanıcının var olup olmadığı yanıttan anlaşılmaz.
      throw new AppError(401, 'bad_credentials', 'E-posta ya da parola hatalı.');
    }
    await db.query('delete from login_attempts where key = $1', [keys.acct]);
    await audit(db, ctxOf(req, { id: u.id, orgId: u.org_id, name: u.name }), { action: 'auth.login', outcome: 'ok', data: { mfa: u.totp_enabled } });
    return finishLogin(req, reply, u.id, u.org_id, u.totp_enabled);
  });

  app.post('/auth/mfa/verify', async (req, reply) => {
    const actor = requireActor(req, { allowMfaPending: true });
    if (!req.mfaPending) throw new AppError(400, 'bad_request', 'Bu oturum için doğrulama beklenmiyor.');
    const code = z.object({ code: z.string().max(12) }).parse(req.body).code;
    const keyAcct = 'mfa:' + actor.id;
    if (await lockedUntil(db, keyAcct, new Date())) throw new AppError(429, 'rate_limited', 'Çok fazla hatalı kod. Biraz sonra tekrar deneyin.');
    const [u] = await db.query<{ totp_secret: string; totp_last_step: number | null }>('select totp_secret, totp_last_step from users where id = $1', [actor.id]);
    const step = u ? verifyTotp(u.totp_secret, code, { lastStep: u.totp_last_step }) : null;
    // BUS-02: kod adımı koşullu yazılır; aynı kodla eşzamanlı ikinci istek tekrar oynatma sayılır.
    const used = step === null ? [] : await db.query('update users set totp_last_step = $2 where id = $1 and (totp_last_step is null or totp_last_step < $2) returning id', [actor.id, step]);
    if (!used.length) {
      await recordFailure(db, keyAcct, 5, new Date());
      await audit(db, ctxOf(req, actor), { action: 'auth.mfa', outcome: 'failed' });
      throw new AppError(401, 'bad_code', 'Kod hatalı.');
    }
    // SES-02: doğrulama sonrası yeni oturum kimliği, eski (yarım) oturum iptal.
    await db.query('update sessions set revoked_at = now() where id = $1', [req.sessionId]);
    await audit(db, ctxOf(req, actor), { action: 'auth.mfa', outcome: 'ok' });
    return finishLogin(req, reply, actor.id, actor.orgId, false);
  });

  app.post('/auth/logout', async (req) => {
    if (req.sessionId) {
      await db.query('update sessions set revoked_at = now() where id = $1', [req.sessionId]);
      await audit(db, ctxOf(req, req.actor), { action: 'auth.logout' });
    }
    return { ok: true };
  });

  app.get('/auth/me', async (req) => {
    const a = requireActor(req, { allowMfaPending: true });
    const [org] = await db.query<{ name: string }>('select name from orgs where id = $1', [a.orgId]);
    const teams = await db.query<{ id: string; key: string; name: string }>('select t.id, t.key, t.name from teams t join team_members m on m.team_id = t.id where m.user_id = $1', [a.id]);
    const [u] = await db.query<{ title: string | null }>('select title from users where id = $1', [a.id]);
    return {
      product: PRODUCT_NAME,
      org: org?.name,
      mfaPending: !!req.mfaPending,
      user: { id: a.id, name: a.name, email: a.email, title: u?.title ?? null, roles: a.roles, teams, mfa: a.mfa },
      mfaEnrollmentRequired: cfg.REQUIRE_ADMIN_MFA && a.roles.includes('admin') && !a.mfa,
      demo: cfg.DEMO_MODE,
    };
  });

  app.post('/auth/mfa/setup', async (req) => {
    const a = requireActor(req);
    if (a.mfa) throw new AppError(409, 'conflict', 'İki adımlı doğrulama zaten açık.');
    const secret = generateTotpSecret();
    await db.query('update users set totp_secret = $2, totp_enabled = false where id = $1', [a.id, secret]);
    return { secret, uri: otpauthUri(PRODUCT_NAME, a.email, secret) };
  });

  app.post('/auth/mfa/enable', async (req, reply) => {
    const a = requireActor(req);
    const code = z.object({ code: z.string().max(12) }).parse(req.body).code;
    const [u] = await db.query<{ totp_secret: string | null }>('select totp_secret from users where id = $1', [a.id]);
    const step = u?.totp_secret ? verifyTotp(u.totp_secret, code) : null;
    if (step === null) throw new AppError(400, 'bad_code', 'Kod hatalı. Uygulamadaki güncel kodu yazın.');
    await db.query('update users set totp_enabled = true, totp_last_step = $2 where id = $1', [a.id, step]);
    // Yetki değişimi: diğer oturumlar iptal, bu istemciye yeni oturum (SES-02, SES-04).
    await revokeUserSessions(db, a.id);
    await audit(db, ctxOf(req, a), { action: 'auth.mfa_enabled' });
    return finishLogin(req, reply, a.id, a.orgId, false);
  });

  // ---- demo: tek tıkla rol değiştirme. Üretimde DEMO_MODE açılamaz (config.ts, KEY-01). ----
  app.get('/auth/demo-users', async () => {
    if (!cfg.DEMO_MODE) throw new AppError(404, 'not_found', 'Bulunamadı.');
    const rows = await db.query<{ email: string; name: string; title: string; active: boolean }>('select email, name, title, active from users where not is_service order by name');
    return rows
      .filter((r) => r.active)
      .map((r) => ({ ...r, persona: USERS.find((u) => u.email === r.email)?.persona ?? null }))
      .sort((x, y) => Number(!!y.persona) - Number(!!x.persona));
  });

  app.post('/auth/demo-login', async (req, reply) => {
    if (!cfg.DEMO_MODE) throw new AppError(404, 'not_found', 'Bulunamadı.');
    const email = z.object({ email: z.string().email() }).parse(req.body).email.toLowerCase();
    const [u] = await db.query<{ id: string; org_id: string; name: string; active: boolean; is_service: boolean }>('select id, org_id, name, active, is_service from users where email = $1', [email]);
    if (!u || !u.active || u.is_service) throw new AppError(404, 'not_found', 'Kullanıcı bulunamadı.');
    await audit(db, ctxOf(req, { id: u.id, orgId: u.org_id, name: u.name }), { action: 'auth.demo_login' });
    return finishLogin(req, reply, u.id, u.org_id, false);
  });
}
