import type { Db, Queryable } from '../db/index.ts';
import { sha256 } from '../lib/util.ts';

export interface Actor {
  id: string;
  orgId: string;
  name: string;
  email: string;
  roles: string[];
  teamIds: string[];
  isService: boolean;
  mfa: boolean;
}

export interface Ctx {
  db: Queryable;
  actor: Actor;
  now: Date;
  requestId: string;
  ip?: string;
}

export const ROLE_LABELS: Record<string, string> = {
  admin: 'Platform yöneticisi',
  auditor: 'Denetçi',
  portfolio: 'Portföy yöneticisi',
  cm: 'Değişiklik yöneticisi (CM)',
  netsec_approver: 'Ağ güvenliği yetkilisi',
  ciso: 'Bilgi güvenliği yöneticisi',
  budget_owner: 'Bütçe sahibi',
  iam_approver: 'Kimlik ve erişim yetkilisi',
};

export const hasRole = (a: Actor, r: string) => a.roles.includes(r);
export const inTeamIds = (a: Actor, teamId: string | null) => !!teamId && a.teamIds.includes(teamId);
/** Kurumdaki tüm kayıtları okuyabilen roller (yazma yetkisi vermez). */
export const isBroadReader = (a: Actor) => hasRole(a, 'admin') || hasRole(a, 'auditor') || hasRole(a, 'portfolio');

export async function loadActor(q: Queryable, userId: string): Promise<Actor | null> {
  const [u] = await q.query<{ id: string; org_id: string; name: string; email: string; roles: string[]; is_service: boolean; active: boolean; totp_enabled: boolean }>(
    'select id, org_id, name, email, roles, is_service, active, totp_enabled from users where id = $1',
    [userId],
  );
  if (!u || !u.active) return null;
  const teams = await q.query<{ team_id: string }>('select team_id from team_members where user_id = $1', [userId]);
  return { id: u.id, orgId: u.org_id, name: u.name, email: u.email, roles: u.roles, teamIds: teams.map((t) => t.team_id), isService: u.is_service, mfa: u.totp_enabled };
}

export interface Directory {
  users: Map<string, { id: string; name: string; email: string; title: string | null; department: string | null; active: boolean; manager_id: string | null }>;
  teams: Map<string, { id: string; key: string; name: string; department: string | null; lead_id: string | null }>;
  teamByKey: Map<string, { id: string; key: string; name: string }>;
}

export async function directory(q: Queryable, orgId: string): Promise<Directory> {
  const users = await q.query<Directory['users'] extends Map<string, infer U> ? U : never>(
    'select id, name, email, title, department, active, manager_id from users where org_id = $1',
    [orgId],
  );
  const teams = await q.query<Directory['teams'] extends Map<string, infer T> ? T : never>('select id, key, name, department, lead_id from teams where org_id = $1', [orgId]);
  return {
    users: new Map(users.map((u) => [u.id, u])),
    teams: new Map(teams.map((t) => [t.id, t])),
    teamByKey: new Map(teams.map((t) => [t.key, t])),
  };
}

// ---- Denetim kaydı (LOG-01) -------------------------------------------------------------------
// Ekleme-yalnız, hash zincirli: her satır öncekinin özetini taşır; zincir /audit/verify ile doğrulanır.

export interface AuditEntry {
  action: string;
  objectType?: string;
  objectId?: string;
  outcome?: 'ok' | 'denied' | 'failed';
  reason?: string;
  data?: Record<string, unknown>;
}

function canonical(v: unknown): unknown {
  if (Array.isArray(v)) return v.map(canonical);
  if (v && typeof v === 'object' && !(v instanceof Date)) {
    return Object.fromEntries(
      Object.keys(v as object)
        .sort()
        .map((k) => [k, canonical((v as Record<string, unknown>)[k])]),
    );
  }
  return v;
}

export function auditHash(prev: string, row: { org_id: string | null; at: Date; actor_id: string | null; action: string; object_type: string | null; object_id: string | null; outcome: string; reason: string | null; data: unknown; request_id: string | null }) {
  return sha256(
    prev +
      JSON.stringify(canonical([row.org_id, new Date(row.at).toISOString(), row.actor_id, row.action, row.object_type, row.object_id, row.outcome, row.reason, row.data, row.request_id])),
  );
}

export async function audit(q: Queryable, ctx: Pick<Ctx, 'now' | 'requestId' | 'ip'> & { actor?: Pick<Actor, 'id' | 'orgId' | 'name'> | null; orgId?: string }, e: AuditEntry): Promise<void> {
  // Zincir tek sırayla büyür: işlem dışından çağrıldıysa kilit, son özet okuma ve ekleme tek işlemde yapılır.
  if ('tx' in q && typeof (q as { tx?: unknown }).tx === 'function') return (q as Db).tx((t) => audit(t, ctx, e));
  await q.query('select pg_advisory_xact_lock(7331)');
  const [last] = await q.query<{ hash: string }>('select hash from audit_log order by id desc limit 1');
  const prev = last?.hash ?? 'genesis';
  const row = {
    org_id: ctx.actor?.orgId ?? ctx.orgId ?? null,
    at: ctx.now,
    actor_id: ctx.actor?.id ?? null,
    action: e.action,
    object_type: e.objectType ?? null,
    object_id: e.objectId ?? null,
    outcome: e.outcome ?? 'ok',
    reason: e.reason ?? null,
    data: JSON.parse(JSON.stringify(e.data ?? {})),
    request_id: ctx.requestId,
  };
  const hash = auditHash(prev, row);
  await q.query(
    `insert into audit_log (org_id, at, actor_id, actor_label, action, object_type, object_id, outcome, reason, data, request_id, ip, prev_hash, hash)
     values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10::jsonb,$11,$12,$13,$14)`,
    [row.org_id, row.at, row.actor_id, ctx.actor?.name ?? null, row.action, row.object_type, row.object_id, row.outcome, row.reason, JSON.stringify(row.data), row.request_id, ctx.ip ?? null, prev, hash],
  );
}
