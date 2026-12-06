import type { Queryable } from '../db/index.ts';
import { forbidden, notFound } from '../lib/util.ts';
import { visibleFields } from './catalog.ts';
import { directory, hasRole, inTeamIds, isBroadReader, ROLE_LABELS, type Ctx, type Directory } from './context.ts';
import { canView, getTicket, inTeam, isRequesterOf, OPEN_STATUSES, visibilityParams, visibilitySql, type Status, type TicketRow, type WorkOrderRow } from './engine.ts';

export const STATUS_LABELS: Record<Status, string> = {
  new: 'Yeni',
  awaiting_approval: 'Onay bekliyor',
  waiting_requester: 'Talep sahibinden bilgi bekleniyor',
  in_progress: 'İşlemde',
  validating: 'Doğrulamada',
  resolved: 'Çözüldü',
  closed: 'Kapandı',
  rejected: 'Reddedildi',
  cancelled: 'İptal edildi',
};

interface ApprovalRow {
  id: string;
  ticket_id: string;
  seq: number;
  step_key: string;
  label: string;
  kind: string;
  approver_id: string | null;
  role: string | null;
  risk: string | null;
  scope_version: number;
  status: string;
  reason: string | null;
  decided_by: string | null;
  decided_at: Date | null;
  activated_at: Date | null;
  created_at: Date;
}
interface ControlRow {
  id: string;
  ticket_id: string;
  asset_id: string | null;
  key: string;
  label: string;
  expected: string;
  team_id: string;
  status: string;
  observed: string | null;
  source: string | null;
  evidence: string | null;
  checked_at: Date | null;
  checked_by: string | null;
  created_at: Date;
}

export interface NextStep {
  kind: 'requester' | 'approval' | 'team' | 'validation' | 'accept' | 'triage' | 'none';
  who: string;
  text: string;
  since: Date | null;
}

const teamLabel = (dir: Directory, tid: string | null) => (tid ? (dir.teams.get(tid)?.name ?? 'Ekip') : 'Atanmamış');
const userLabel = (dir: Directory, uid: string | null) => (uid ? (dir.users.get(uid)?.name ?? '') : '');
const approverLabel = (dir: Directory, a: ApprovalRow) => (a.approver_id ? userLabel(dir, a.approver_id) : (ROLE_LABELS[a.role ?? ''] ?? 'Yetkili'));
const ref = (n: number) => `TK-${n}`;
const woRef = (n: number) => `İE-${n}`;

/** "Sonraki adım": talep satırında işin kimde olduğu ve ne kadardır beklediği. */
export function nextStep(t: TicketRow, aps: ApprovalRow[], wos: WorkOrderRow[], ctrls: ControlRow[], dir: Directory): NextStep {
  switch (t.status) {
    case 'waiting_requester':
      return { kind: 'requester', who: userLabel(dir, t.requester_id), text: `Talep sahibinden bilgi bekleniyor: ${t.waiting_reason ?? ''}`.trim(), since: t.status_since };
    case 'awaiting_approval': {
      const a = aps.find((x) => x.status === 'pending');
      return a
        ? { kind: 'approval', who: approverLabel(dir, a), text: `${a.label} bekleniyor`, since: a.activated_at }
        : { kind: 'approval', who: 'Yetkili', text: 'Onay bekleniyor', since: t.status_since };
    }
    case 'in_progress': {
      const active = wos.filter((w) => w.status === 'ready' || w.status === 'in_progress');
      if (!active.length) return { kind: 'team', who: teamLabel(dir, t.owner_team_id), text: 'İnceleniyor', since: t.status_since };
      const since = active.map((w) => w.started_at ?? w.ready_at ?? w.created_at).sort((a, b) => +a - +b)[0] ?? null;
      if (active.length === 1) {
        const w = active[0]!;
        const verb = w.status === 'in_progress' ? 'üzerinde çalışıyor' : 'sırada';
        return { kind: 'team', who: teamLabel(dir, w.team_id), text: `${w.title} ${verb}${w.waiting_reason ? ` · ${w.waiting_reason}` : ''}`, since };
      }
      return { kind: 'team', who: [...new Set(active.map((w) => teamLabel(dir, w.team_id)))].join(', '), text: `${active.length} paralel iş: ${active.map((w) => w.title).join(', ')}`, since };
    }
    case 'validating': {
      const open = ctrls.filter((c) => c.status === 'pending' || c.status === 'failed');
      return {
        kind: 'validation',
        who: [...new Set(open.map((c) => teamLabel(dir, c.team_id)))].join(', ') || teamLabel(dir, t.owner_team_id),
        text: open.map((c) => (c.status === 'failed' ? `${c.label} başarısız` : c.expected)).join(', ') || 'Kontroller doğrulanıyor',
        since: t.status_since,
      };
    }
    case 'new':
      return { kind: 'triage', who: teamLabel(dir, t.owner_team_id), text: t.assignee_id ? `${userLabel(dir, t.assignee_id)} inceliyor` : 'İlk inceleme, henüz üstlenilmedi', since: t.status_since };
    case 'resolved':
      return { kind: 'accept', who: userLabel(dir, t.requester_id), text: 'Teslim kabulü bekleniyor', since: t.status_since };
    default:
      return { kind: 'none', who: '', text: STATUS_LABELS[t.status], since: t.closed_at };
  }
}

/** Talep sahibinin iç yazışmaları görmeden okuyacağı ilerleme özeti. */
export function requesterSummary(t: TicketRow, aps: ApprovalRow[], wos: WorkOrderRow[], ctrls: ControlRow[], dir: Directory): string {
  const plan = t.type_snapshot.spec.plan;
  const parts: string[] = [];
  const approved = aps.filter((a) => a.status === 'approved');
  if (approved.length && t.status !== 'awaiting_approval') parts.push('Onaylar tamam.');
  for (const w of [...wos].filter((x) => x.status === 'done').sort((a, b) => +(a.completed_at ?? 0) - +(b.completed_at ?? 0))) {
    const step = plan.find((p) => p.key === w.plan_key);
    parts.push((step?.done ?? `${w.title} tamamlandı`) + '.');
  }
  for (const c of ctrls.filter((x) => x.status === 'passed')) parts.push(`${c.label} doğrulandı.`);
  for (const c of ctrls.filter((x) => x.status === 'pending' && t.status === 'validating')) parts.push(`${c.expected}.`);
  const n = nextStep(t, aps, wos, ctrls, dir);
  if (n.kind === 'team' || n.kind === 'validation' || n.kind === 'triage') parts.push(`Sıradaki ekip: ${n.who}.`);
  if (n.kind === 'approval') parts.push(`${n.text}: ${n.who}.`);
  if (n.kind === 'requester') parts.push('Sizden bilgi bekleniyor.');
  if (n.kind === 'accept') parts.push('Teslim edildi; kabulünüz bekleniyor.');
  if (t.status === 'closed') parts.push('Talep kapandı.');
  if (t.status === 'rejected') parts.push('Talep reddedildi.');
  return parts.join(' ') || 'Talebiniz alındı.';
}

type LinkedWo = WorkOrderRow & { linked?: boolean };

async function batch(q: Queryable, ticketIds: string[]) {
  if (!ticketIds.length) return { aps: [] as ApprovalRow[], wos: [] as LinkedWo[], ctrls: [] as ControlRow[] };
  const [aps, own, linked, ctrls] = await Promise.all([
    q.query<ApprovalRow>('select * from approvals where ticket_id = any($1::text[]) order by seq', [ticketIds]),
    q.query<WorkOrderRow>("select * from work_orders where ticket_id = any($1::text[]) order by number", [ticketIds]),
    // Ortak işe bağlı talebin sonraki adımı, bağlandığı işin durumundan okunur.
    q.query<WorkOrderRow & { link_ticket: string }>('select w.*, l.ticket_id as link_ticket from ticket_links l join work_orders w on w.id = l.work_order_id where l.ticket_id = any($1::text[])', [ticketIds]),
    q.query<ControlRow>('select * from controls where ticket_id = any($1::text[]) order by created_at', [ticketIds]),
  ]);
  const wos: LinkedWo[] = [...own.filter((w) => w.status !== 'cancelled'), ...linked.map(({ link_ticket, ...w }) => ({ ...w, ticket_id: link_ticket, linked: true }))];
  return { aps, wos, ctrls, cancelled: own.filter((w) => w.status === 'cancelled') };
}

export function ticketRow(t: TicketRow, b: Awaited<ReturnType<typeof batch>>, dir: Directory, now: Date) {
  const aps = b.aps.filter((a) => a.ticket_id === t.id);
  const wos = b.wos.filter((w) => w.ticket_id === t.id);
  const ctrls = b.ctrls.filter((c) => c.ticket_id === t.id);
  return {
    id: t.id,
    number: t.number,
    ref: ref(t.number),
    title: t.title,
    type: t.type_snapshot.name,
    family: t.type_snapshot.family,
    status: t.status,
    statusLabel: STATUS_LABELS[t.status],
    priority: t.priority,
    ownerTeam: teamLabel(dir, t.owner_team_id),
    assignee: userLabel(dir, t.assignee_id) || null,
    requester: userLabel(dir, t.requester_id),
    openedBy: userLabel(dir, t.opened_by_id),
    customer: t.customer,
    source: t.source,
    createdAt: t.created_at,
    updatedAt: t.updated_at,
    dueAt: t.due_at,
    overdue: !!t.due_at && OPEN_STATUSES.includes(t.status) && t.due_at < now,
    next: nextStep(t, aps, wos, ctrls, dir),
    progress: wos.length ? { done: wos.filter((w) => w.status === 'done').length, total: wos.length } : null,
  };
}

export type TicketView = 'mine' | 'assigned' | 'team' | 'waiting_requester' | 'unowned' | 'open' | 'all' | 'closed';

export async function listTickets(ctx: Ctx, view: TicketView, search?: string) {
  const a = ctx.actor;
  const p: unknown[] = visibilityParams(a);
  const where = [visibilitySql('t')];
  if (view === 'mine') where.push('(t.requester_id = $2 or t.opened_by_id = $2)');
  if (view === 'assigned') where.push("(t.assignee_id = $2 or exists (select 1 from work_orders x where x.ticket_id = t.id and x.assignee_id = $2 and x.status not in ('done','cancelled')))");
  if (view === 'team') where.push("(t.owner_team_id = any($3::text[]) or exists (select 1 from work_orders x where x.ticket_id = t.id and x.team_id = any($3::text[]) and x.status not in ('done','cancelled')))");
  if (view === 'waiting_requester') where.push("t.status = 'waiting_requester'");
  if (view === 'unowned') {
    p.push(new Date(ctx.now.getTime() - 2 * 86400_000));
    where.push(`t.assignee_id is null and t.status = 'new' and t.created_at < $${p.length}`);
  }
  if (['mine', 'assigned', 'team', 'open', 'unowned'].includes(view)) where.push("t.status in ('new','awaiting_approval','waiting_requester','in_progress','validating','resolved')");
  if (view === 'closed') where.push("t.status in ('closed','rejected','cancelled')");
  if (search?.trim()) {
    p.push(`%${search.trim().slice(0, 100)}%`);
    where.push(`(t.title ilike $${p.length} or ('TK-' || t.number) ilike $${p.length} or coalesce(t.customer,'') ilike $${p.length})`);
  }
  const rows = await ctx.db.query<TicketRow>(`select t.* from tickets t where ${where.join(' and ')} order by t.updated_at desc limit 300`, p);
  const dir = await directory(ctx.db, a.orgId);
  const b = await batch(ctx.db, rows.map((r) => r.id));
  return rows.map((t) => ticketRow(t, b, dir, ctx.now));
}

export async function ticketDetail(ctx: Ctx, number: number) {
  const a = ctx.actor;
  const t = await getTicket(ctx.db, a.orgId, { number });
  const view = await canView(ctx.db, a, t);
  if (!view) throw notFound('Talep bulunamadı.');
  const dir = await directory(ctx.db, a.orgId);
  const b = await batch(ctx.db, [t.id]);
  const staff = view === 'staff';
  const owner = inTeam(a, t.owner_team_id) || hasRole(a, 'admin');
  const requester = isRequesterOf(a, t);
  const spec = t.type_snapshot.spec;

  const [events, comments, scopes, links, assets, linkedFrom] = await Promise.all([
    ctx.db.query<{ id: string; kind: string; summary: string; public: boolean; actor_id: string | null; created_at: Date }>(
      `select id::text as id, kind, summary, public, actor_id, created_at from ticket_events where ticket_id = $1 ${staff ? '' : 'and public'} order by created_at, ticket_events.id`,
      [t.id],
    ),
    ctx.db.query<{ id: string; author_id: string; visibility: string; body: string; created_at: Date }>(
      `select id, author_id, visibility, body, created_at from comments where ticket_id = $1 ${staff ? '' : "and visibility = 'public'"} order by created_at`,
      [t.id],
    ),
    ctx.db.query<{ version: number; fields: Record<string, unknown>; reason: string | null; created_by: string | null; created_at: Date }>(
      'select version, fields, reason, created_by, created_at from ticket_scopes where ticket_id = $1 order by version',
      [t.id],
    ),
    ctx.db.query<{ number: number; title: string; status: string; team_id: string; ticket_number: number }>(
      'select w.number, w.title, w.status, w.team_id, tt.number as ticket_number from ticket_links l join work_orders w on w.id = l.work_order_id join tickets tt on tt.id = w.ticket_id where l.ticket_id = $1',
      [t.id],
    ),
    ctx.db.query<{ id: string; code: string; name: string; kind: string; status: string; expires_at: Date | null }>(
      "select id, code, name, kind, status, expires_at from assets where org_id = $1 and (origin_ticket_id = $2 or id = $3)",
      [a.orgId, t.id, typeof t.fields.asset_id === 'string' ? t.fields.asset_id : ''],
    ),
    // Ortak işe bağlı diğer taleplerin yalnız sayısı: başka müşterinin yazışması görünmez.
    ctx.db.query<{ wo: number; n: number }>(
      'select w.number as wo, count(*)::int as n from ticket_links l join work_orders w on w.id = l.work_order_id where w.ticket_id = $1 group by w.number',
      [t.id],
    ),
  ]);

  const fieldDefs = visibleFields(spec, t.fields);
  const fieldValue = (k: string, v: unknown) => {
    const def = spec.fields.find((f) => f.key === k);
    if (def?.type === 'user') return userLabel(dir, String(v));
    if (def?.type === 'bool') return v ? 'Evet' : 'Hayır';
    return String(v);
  };
  const prevScope = scopes.length > 1 ? scopes[scopes.length - 2]!.fields : null;
  const curScope = scopes[scopes.length - 1]?.fields ?? {};

  const timeline = [
    ...events.map((e) => ({ id: 'e' + e.id, type: 'event' as const, kind: e.kind, text: e.summary, internal: !e.public, actor: userLabel(dir, e.actor_id), at: e.created_at })),
    ...comments.map((c) => ({ id: 'c' + c.id, type: 'comment' as const, kind: c.visibility, text: c.body, internal: c.visibility === 'internal', actor: userLabel(dir, c.author_id), at: c.created_at })),
  ].sort((x, y) => +new Date(x.at) - +new Date(y.at));

  const members = t.owner_team_id
    ? await ctx.db.query<{ id: string; name: string }>('select u.id, u.name from team_members m join users u on u.id = m.user_id where m.team_id = $1 and u.active order by u.name', [t.owner_team_id])
    : [];
  const teams = [...dir.teams.values()].map((x) => ({ key: x.key, name: x.name }));
  const canEditScope = requester && ['awaiting_approval', 'waiting_requester'].includes(t.status);

  return {
    view,
    ticket: {
      ...ticketRow(t, b, dir, ctx.now),
      description: t.description,
      requesterTitle: dir.users.get(t.requester_id)?.title ?? null,
      waitingReason: t.waiting_reason,
      scopeVersion: t.scope_version,
      expiresAt: t.expires_at,
      externalRef: staff ? t.external_ref : null,
      statusSince: t.status_since,
      resolvedAt: t.resolved_at,
      fields: fieldDefs.filter((f) => t.fields[f.key] !== undefined).map((f) => ({ key: f.key, label: f.label, value: fieldValue(f.key, t.fields[f.key]), scope: !!f.scope })),
      rawFields: canEditScope ? t.fields : undefined,
      formFields: canEditScope ? spec.fields : undefined,
    },
    summary: requesterSummary(t, b.aps, b.wos, b.ctrls, dir),
    approvals: b.aps.map((x) => ({
      id: x.id,
      label: x.label,
      approver: approverLabel(dir, x),
      status: x.status,
      reason: x.reason,
      decidedBy: userLabel(dir, x.decided_by) || null,
      decidedAt: x.decided_at,
      activatedAt: x.activated_at,
      scopeVersion: x.scope_version,
      canDecide: x.status === 'pending' && !requester && (x.approver_id === a.id || (!!x.role && hasRole(a, x.role))),
    })),
    workOrders: [...b.wos.filter((w) => !w.linked), ...(b.cancelled ?? [])].sort((x, y) => x.number - y.number).map((w) => ({
      id: w.id,
      number: w.number,
      ref: woRef(w.number),
      title: w.title,
      team: teamLabel(dir, w.team_id),
      assignee: userLabel(dir, w.assignee_id) || null,
      status: w.status,
      dependsOn: w.depends_on.map((d) => b.wos.find((x) => x.id === d)).filter(Boolean).map((x) => woRef(x!.number)),
      outputSpec: w.output_spec,
      outputs: w.outputs,
      inputs: staff ? w.inputs : {},
      waitingReason: w.waiting_reason,
      result: staff ? w.result : null,
      attempts: w.attempts,
      readyAt: w.ready_at,
      startedAt: w.started_at,
      completedAt: w.completed_at,
      dueAt: w.due_at,
      linkedTickets: linkedFrom.find((l) => l.wo === w.number)?.n ?? 0,
      canAct: (inTeamIds(a, w.team_id) || hasRole(a, 'admin')) && OPEN_STATUSES.includes(t.status),
    })),
    controls: b.ctrls.map((c) => ({
      id: c.id,
      label: c.label,
      expected: c.expected,
      team: teamLabel(dir, c.team_id),
      status: c.status,
      observed: c.observed,
      source: c.source,
      evidence: staff ? c.evidence : null,
      checkedAt: c.checked_at,
      checkedBy: userLabel(dir, c.checked_by) || null,
      canAct: (inTeamIds(a, c.team_id) || hasRole(a, 'admin')) && ['in_progress', 'validating'].includes(t.status),
      canWaive: hasRole(a, 'ciso') || hasRole(a, 'admin'),
    })),
    assets: assets.map((x) => ({ ...x })),
    linkedWork: links.map((l) => ({ ref: woRef(l.number), title: l.title, status: l.status, team: teamLabel(dir, l.team_id), ticket: staff ? ref(l.ticket_number) : null })),
    scopes: scopes.map((s) => ({ version: s.version, fields: s.fields, reason: s.reason, by: userLabel(dir, s.created_by), at: s.created_at })),
    scopeDiff: prevScope ? diff(prevScope, curScope) : [],
    timeline,
    permissions: {
      owner,
      requester,
      staff,
      canClaim: owner && OPEN_STATUSES.includes(t.status) && t.assignee_id !== a.id,
      canResolve: owner && ['new', 'in_progress'].includes(t.status) && b.wos.every((w) => ['done', 'cancelled'].includes(w.status)),
      canAccept: requester && t.status === 'resolved',
      canReopen: (requester || owner) && t.status === 'resolved',
      canCancel: requester && ['new', 'awaiting_approval', 'waiting_requester'].includes(t.status),
      canChangeScope: canEditScope,
      canTransfer: owner && OPEN_STATUSES.includes(t.status),
      canLink: staff && OPEN_STATUSES.includes(t.status),
      canInternal: staff && !hasRole(a, 'auditor'),
      canComment: !(hasRole(a, 'auditor') && !owner && !requester),
    },
    members,
    teams,
  };
}

function diff(prev: Record<string, unknown>, cur: Record<string, unknown>) {
  const keys = new Set([...Object.keys(prev), ...Object.keys(cur)]);
  return [...keys].filter((k) => JSON.stringify(prev[k]) !== JSON.stringify(cur[k])).map((k) => ({ key: k, before: prev[k] ?? null, after: cur[k] ?? null }));
}

// ---- ekip kuyruğu (liste ve Kanban aynı kayıtları kullanır) -----------------------------------

export async function workQueue(ctx: Ctx, scope: 'team' | 'all') {
  const a = ctx.actor;
  if (scope === 'all' && !isBroadReader(a)) throw forbidden();
  // $2 her iki dalda da geçer (kullanılmayan parametrenin tipi çıkarılamaz).
  const teamFilter = scope === 'all' ? '$2::text[] is not null' : 'w.team_id = any($2::text[])';
  const since = new Date(ctx.now.getTime() - 7 * 86400_000);
  const wos = await ctx.db.query<WorkOrderRow & { t_number: number; t_title: string; t_priority: string; t_customer: string | null; t_status: string }>(
    `select w.*, t.number as t_number, t.title as t_title, t.priority as t_priority, t.customer as t_customer, t.status as t_status
     from work_orders w join tickets t on t.id = w.ticket_id
     where w.org_id = $1 and ${teamFilter} and t.status not in ('cancelled','rejected') and (w.status in ('ready','in_progress','blocked') or (w.status = 'done' and w.completed_at > $3))
     order by w.number`,
    [a.orgId, a.teamIds, since],
  );
  const tickets = await ctx.db.query<TicketRow>(
    `select t.* from tickets t where t.org_id = $1 and ${scope === 'all' ? '$2::text[] is not null' : 't.owner_team_id = any($2::text[])'}
       and (t.status = 'new' or (t.status in ('in_progress','resolved') and not exists (select 1 from work_orders w where w.ticket_id = t.id) and (t.status <> 'resolved' or t.resolved_at > $3)))`,
    [a.orgId, a.teamIds, since],
  );
  const dir = await directory(ctx.db, a.orgId);
  const depIds = [...new Set(wos.flatMap((w) => w.depends_on))];
  const numberOf = new Map((await ctx.db.query<{ id: string; number: number }>('select id, number from work_orders where id = any($1::text[])', [depIds])).map((w) => [w.id, w.number]));
  const column = (s: string, waiting: string | null) => (s === 'done' || s === 'resolved' ? 'done' : s === 'blocked' || waiting ? 'waiting' : s === 'in_progress' ? 'doing' : 'todo');
  const items = [
    ...wos.map((w) => ({
      id: w.id,
      kind: 'work_order' as const,
      ref: woRef(w.number),
      title: w.title,
      ticketNumber: w.t_number,
      ticketRef: ref(w.t_number),
      ticketTitle: w.t_title,
      team: teamLabel(dir, w.team_id),
      teamId: w.team_id,
      assignee: userLabel(dir, w.assignee_id) || null,
      assigneeId: w.assignee_id,
      status: w.status,
      column: column(w.status, w.waiting_reason),
      waitingReason: w.status === 'blocked' ? `Önceki adım bekleniyor: ${w.depends_on.map((d) => woRef(numberOf.get(d) ?? 0)).join(', ')}` : w.waiting_reason,
      since: w.started_at ?? w.ready_at ?? w.created_at,
      dueAt: w.due_at,
      overdue: !!w.due_at && w.status !== 'done' && w.due_at < ctx.now,
      priority: w.t_priority,
      customer: w.t_customer,
      outputSpec: w.output_spec,
      inputs: w.inputs,
      canAct: inTeamIds(a, w.team_id) || hasRole(a, 'admin'),
    })),
    ...tickets.map((t) => ({
      id: t.id,
      kind: 'ticket' as const,
      ref: ref(t.number),
      title: t.title,
      ticketNumber: t.number,
      ticketRef: ref(t.number),
      ticketTitle: t.title,
      team: teamLabel(dir, t.owner_team_id),
      teamId: t.owner_team_id,
      assignee: userLabel(dir, t.assignee_id) || null,
      assigneeId: t.assignee_id,
      status: t.status,
      column: column(t.status === 'resolved' ? 'done' : t.assignee_id ? 'in_progress' : 'ready', null),
      waitingReason: t.assignee_id || t.status === 'resolved' ? null : 'Henüz üstlenilmedi',
      since: t.status_since,
      dueAt: t.due_at,
      overdue: !!t.due_at && t.status === 'new' && t.due_at < ctx.now,
      priority: t.priority,
      customer: t.customer,
      outputSpec: [],
      inputs: {},
      canAct: inTeamIds(a, t.owner_team_id) || hasRole(a, 'admin'),
    })),
  ];
  return { items, me: a.id, teams: a.teamIds.map((x) => ({ id: x, name: teamLabel(dir, x) })) };
}

// ---- onay kutusu ------------------------------------------------------------------------------

export async function approvalsInbox(ctx: Ctx) {
  const a = ctx.actor;
  const rows = await ctx.db.query<ApprovalRow & { t_number: number }>(
    `select ap.*, t.number as t_number from approvals ap join tickets t on t.id = ap.ticket_id
     where ap.org_id = $1 and (ap.approver_id = $2 or ap.role = any($3::text[]))
       and t.requester_id <> $2 and t.opened_by_id <> $2
       and (ap.status in ('pending','info_requested') or (ap.decided_by = $2 and ap.decided_at > $4))
     order by ap.activated_at nulls last`,
    [a.orgId, a.id, a.roles, new Date(ctx.now.getTime() - 14 * 86400_000)],
  );
  const dir = await directory(ctx.db, a.orgId);
  const out = [];
  for (const ap of rows) {
    const t = await getTicket(ctx.db, a.orgId, { id: ap.ticket_id });
    const spec = t.type_snapshot.spec;
    const all = await ctx.db.query<ApprovalRow>('select * from approvals where ticket_id = $1 order by created_at, seq', [t.id]);
    const scopes = await ctx.db.query<{ version: number; fields: Record<string, unknown>; reason: string | null }>('select version, fields, reason from ticket_scopes where ticket_id = $1 order by version', [t.id]);
    const cur = scopes.find((s) => s.version === ap.scope_version)?.fields ?? {};
    const prev = scopes.find((s) => s.version === ap.scope_version - 1);
    const label = (k: string) => spec.fields.find((f) => f.key === k)?.label ?? k;
    const show = (k: string, v: unknown) => {
      const f = spec.fields.find((x) => x.key === k);
      if (f?.type === 'user') return userLabel(dir, String(v));
      if (f?.type === 'bool') return v ? 'Evet' : 'Hayır';
      return v === null || v === undefined ? '—' : String(v);
    };
    const risks: string[] = [];
    if (ap.risk) risks.push(ap.risk);
    if (t.fields.environment === 'Üretim') risks.push('Üretim ortamı');
    if (t.fields.internet_access === true) risks.push('Dış internet erişimi isteniyor');
    if (['Gizli', 'Kişisel veri'].includes(String(t.fields.data_class))) risks.push(`Veri sınıfı: ${t.fields.data_class}`);
    if (typeof t.fields.amount === 'number' && t.fields.amount > 50000) risks.push(`Tutar eşiği aşıldı: ${t.fields.amount.toLocaleString('tr-TR')} TL`);
    const justification = ['justification', 'reason', 'compensating_control'].map((k) => t.fields[k]).find((v) => typeof v === 'string') as string | undefined;
    const affected = await ctx.db.query<{ code: string; name: string; kind: string }>(
      "select code, name, kind from assets where org_id = $1 and (origin_ticket_id = $2 or id = $3 or (origin_ticket_id = $4 and $4 is not null))",
      [a.orgId, t.id, typeof t.fields.asset_id === 'string' ? t.fields.asset_id : '', t.followup_of],
    );
    out.push({
      id: ap.id,
      label: ap.label,
      status: ap.status,
      reason: ap.reason,
      decidedAt: ap.decided_at,
      waitingSince: ap.activated_at,
      asRole: ap.role ? (ROLE_LABELS[ap.role] ?? ap.role) : null,
      ticket: { number: t.number, ref: ref(t.number), title: t.title, type: t.type_snapshot.name, requester: userLabel(dir, t.requester_id), openedBy: userLabel(dir, t.opened_by_id), createdAt: t.created_at, status: t.status, priority: t.priority },
      justification: justification ?? t.description ?? null,
      scope: Object.entries(cur).map(([k, v]) => ({ key: k, label: label(k), value: show(k, v) })),
      scopeVersion: ap.scope_version,
      diff: prev ? diff(prev.fields, cur).map((d) => ({ label: label(d.key), before: show(d.key, d.before), after: show(d.key, d.after) })) : [],
      changeReason: prev ? (scopes.find((s) => s.version === ap.scope_version)?.reason ?? null) : null,
      risks,
      affected,
      history: all.filter((x) => x.id !== ap.id).map((x) => ({ label: x.label, status: x.status, by: userLabel(dir, x.decided_by) || approverLabel(dir, x), at: x.decided_at, reason: x.reason, scopeVersion: x.scope_version })),
    });
  }
  return out;
}

// ---- varlıklar ve yükümlülükler ---------------------------------------------------------------

interface AssetRow {
  id: string;
  code: string;
  name: string;
  kind: string;
  environment: string | null;
  hostname: string | null;
  ip: string | null;
  service: string | null;
  owner_id: string | null;
  team_id: string | null;
  origin_ticket_id: string | null;
  external_id: string | null;
  approved: Record<string, unknown>;
  observed: Record<string, unknown>;
  observed_at: Date | null;
  observed_source: string | null;
  expires_at: Date | null;
  status: string;
  retired_at: Date | null;
  followup_ticket_id: string | null;
  created_at: Date;
}

export const KIND_LABELS: Record<string, string> = {
  vm: 'Sanal sunucu',
  vpn_access: 'VPN erişimi',
  firewall_rule: 'Firewall kuralı',
  risk_exception: 'Risk istisnası',
  certificate: 'TLS sertifikası',
  access: 'Erişim yetkisi',
};

/** Onaylanan ile gözlenen fark: aynı anahtarda farklı değer, ya da süresi geçtiği hâlde aktif kaynak. */
export function drift(x: AssetRow, now: Date) {
  const out: { key: string; approved: unknown; observed: unknown }[] = [];
  for (const k of Object.keys(x.approved)) {
    if (x.observed[k] !== undefined && String(x.observed[k]) !== String(x.approved[k])) out.push({ key: k, approved: x.approved[k], observed: x.observed[k] });
  }
  if (x.status === 'active' && x.expires_at && x.expires_at < now) out.push({ key: 'süre', approved: x.expires_at.toISOString().slice(0, 10), observed: 'hâlâ aktif' });
  return out;
}

function assetVisibility(ctx: Ctx) {
  const a = ctx.actor;
  // $2 her iki dalda da geçer: kullanılmayan parametrenin tipi çıkarılamaz ve sorgu hata verir.
  return isBroadReader(a) || a.teamIds.length > 0 ? '(true or x.owner_id = $2)' : 'x.owner_id = $2';
}

export async function listAssets(ctx: Ctx) {
  const a = ctx.actor;
  const rows = await ctx.db.query<AssetRow>(`select x.* from assets x where x.org_id = $1 and ${assetVisibility(ctx)} order by x.code`, [a.orgId, a.id]);
  const dir = await directory(ctx.db, a.orgId);
  const origin = new Map((await ctx.db.query<{ id: string; number: number }>('select id, number from tickets where org_id = $1', [a.orgId])).map((t) => [t.id, t.number]));
  return rows.map((x) => ({
    id: x.id,
    code: x.code,
    name: x.name,
    kind: x.kind,
    kindLabel: KIND_LABELS[x.kind] ?? x.kind,
    environment: x.environment,
    hostname: x.hostname,
    ip: x.ip,
    owner: userLabel(dir, x.owner_id) || null,
    ownerActive: x.owner_id ? (dir.users.get(x.owner_id)?.active ?? false) : false,
    team: teamLabel(dir, x.team_id),
    status: x.status,
    expiresAt: x.expires_at,
    originTicket: x.origin_ticket_id ? ref(origin.get(x.origin_ticket_id) ?? 0) : null,
    originNumber: x.origin_ticket_id ? (origin.get(x.origin_ticket_id) ?? null) : null,
    drift: drift(x, ctx.now),
  }));
}

export async function assetCard(ctx: Ctx, assetId: string) {
  const a = ctx.actor;
  const [x] = await ctx.db.query<AssetRow>(`select x.* from assets x where x.org_id = $1 and x.id = $3 and ${assetVisibility(ctx)}`, [a.orgId, a.id, assetId]);
  if (!x) throw notFound('Varlık bulunamadı.');
  const dir = await directory(ctx.db, a.orgId);
  const origin = x.origin_ticket_id ? await getTicket(ctx.db, a.orgId, { id: x.origin_ticket_id }) : null;
  const originAps = origin ? await ctx.db.query<ApprovalRow>("select * from approvals where ticket_id = $1 and status in ('approved','rejected') order by decided_at", [origin.id]) : [];
  const controls = await ctx.db.query<ControlRow>('select * from controls where asset_id = $1 order by created_at', [x.id]);
  const related = await ctx.db.query<TicketRow>(
    `select * from tickets where org_id = $1 and (id = $2 or followup_of = $3 or fields->>'asset_id' = $4) order by created_at desc`,
    [a.orgId, x.followup_ticket_id ?? '', x.origin_ticket_id ?? '', x.id],
  );
  const openWos = origin
    ? await ctx.db.query<{ number: number; title: string; status: string; team_id: string }>("select number, title, status, team_id from work_orders where ticket_id = any($1::text[]) and status not in ('done','cancelled')", [
        related.map((r) => r.id).concat(origin.id),
      ])
    : [];
  return {
    asset: {
      ...x,
      kindLabel: KIND_LABELS[x.kind] ?? x.kind,
      owner: userLabel(dir, x.owner_id) || null,
      ownerActive: x.owner_id ? (dir.users.get(x.owner_id)?.active ?? false) : false,
      team: teamLabel(dir, x.team_id),
      canObserve: inTeamIds(a, x.team_id) || hasRole(a, 'admin'),
      canManage: (x.owner_id === a.id || inTeamIds(a, x.team_id) || hasRole(a, 'admin')) && x.status === 'active',
    },
    drift: drift(x, ctx.now),
    origin: origin
      ? {
          ref: ref(origin.number),
          number: origin.number,
          title: origin.title,
          requester: userLabel(dir, origin.requester_id),
          createdAt: origin.created_at,
          justification: (origin.fields.justification as string) ?? origin.description,
          decisions: originAps.map((d) => ({ label: d.label, status: d.status, by: userLabel(dir, d.decided_by), at: d.decided_at })),
        }
      : null,
    controls: controls.map((c) => ({ label: c.label, status: c.status, observed: c.observed, source: c.source, checkedAt: c.checked_at })),
    related: related.map((r) => ({ ref: ref(r.number), number: r.number, title: r.title, status: r.status, statusLabel: STATUS_LABELS[r.status] })),
    openWork: openWos.map((w) => ({ ref: woRef(w.number), title: w.title, status: w.status, team: teamLabel(dir, w.team_id) })),
  };
}

export async function obligations(ctx: Ctx, days: number) {
  const a = ctx.actor;
  const until = new Date(ctx.now.getTime() + days * 86400_000);
  const rows = await ctx.db.query<AssetRow>(
    `select x.* from assets x where x.org_id = $1 and ${assetVisibility(ctx)} and x.status = 'active' and x.expires_at is not null and x.expires_at < $3 order by x.expires_at`,
    [a.orgId, a.id, until],
  );
  const dir = await directory(ctx.db, a.orgId);
  const follow = new Map(
    (await ctx.db.query<{ id: string; number: number; status: Status }>('select id, number, status from tickets where org_id = $1 and id = any($2::text[])', [a.orgId, rows.map((r) => r.followup_ticket_id).filter(Boolean)])).map((t) => [
      t.id,
      t,
    ]),
  );
  return rows.map((x) => {
    const ownerActive = x.owner_id ? (dir.users.get(x.owner_id)?.active ?? false) : false;
    const f = x.followup_ticket_id ? follow.get(x.followup_ticket_id) : undefined;
    return {
      id: x.id,
      code: x.code,
      name: x.name,
      kind: x.kind,
      kindLabel: KIND_LABELS[x.kind] ?? x.kind,
      owner: userLabel(dir, x.owner_id) || 'Sahipsiz',
      ownerActive,
      // Sahibi ayrılmış iş ekip kuyruğuna döner.
      responsible: ownerActive ? userLabel(dir, x.owner_id) : `${teamLabel(dir, x.team_id)} (sahibi ayrıldı)`,
      team: teamLabel(dir, x.team_id),
      expiresAt: x.expires_at,
      expired: !!x.expires_at && x.expires_at < ctx.now,
      daysLeft: x.expires_at ? Math.ceil((+x.expires_at - +ctx.now) / 86400_000) : null,
      followup: f ? { ref: ref(f.number), number: f.number, statusLabel: STATUS_LABELS[f.status] } : null,
      canManage: x.owner_id === a.id || inTeamIds(a, x.team_id) || hasRole(a, 'admin'),
    };
  });
}

// ---- yönetim raporları ------------------------------------------------------------------------

const pct = (arr: number[], p: number) => {
  if (!arr.length) return null;
  const s = [...arr].sort((x, y) => x - y);
  return s[Math.min(s.length - 1, Math.max(0, Math.ceil((p / 100) * s.length) - 1))]!;
};
const h = (ms: number) => Math.round((ms / 3600_000) * 10) / 10;

export async function reports(ctx: Ctx) {
  const a = ctx.actor;
  if (!isBroadReader(a)) throw forbidden('Raporlar portföy yöneticisi, denetçi ve yöneticiler içindir.');
  const since = new Date(ctx.now.getTime() - 90 * 86400_000);
  const dir = await directory(ctx.db, a.orgId);
  const delivered = await ctx.db.query<TicketRow>("select * from tickets where org_id = $1 and resolved_at is not null and resolved_at > $2 and status in ('resolved','closed')", [a.orgId, since]);
  const b = await batch(ctx.db, delivered.map((t) => t.id));

  const byType = new Map<string, number[]>();
  const phases = { approval: [] as number[], technical: [] as number[], validation: [] as number[] };
  let evidenceTotal = 0;
  let evidenceFull = 0;
  let evidenceWaived = 0;
  for (const t of delivered) {
    const total = +t.resolved_at! - +t.created_at;
    const list = byType.get(t.type_snapshot.name) ?? [];
    list.push(total);
    byType.set(t.type_snapshot.name, list);
    const aps = b.aps.filter((x) => x.ticket_id === t.id && x.status === 'approved');
    const wos = b.wos.filter((x) => x.ticket_id === t.id && x.completed_at);
    const ctrls = b.ctrls.filter((x) => x.ticket_id === t.id);
    const approvedAt = aps.length ? Math.max(...aps.map((x) => +x.decided_at!)) : +t.created_at;
    const builtAt = wos.length ? Math.max(...wos.map((x) => +x.completed_at!)) : approvedAt;
    phases.approval.push(approvedAt - +t.created_at);
    phases.technical.push(builtAt - approvedAt);
    phases.validation.push(+t.resolved_at! - builtAt);
    if (ctrls.length) {
      evidenceTotal++;
      if (ctrls.every((c) => c.status === 'passed')) evidenceFull++;
      else if (ctrls.every((c) => c.status === 'passed' || c.status === 'waived')) evidenceWaived++;
    }
  }
  const all = [...byType.values()].flat();

  const temp = await ctx.db.query<{ expires_at: Date; retired_at: Date | null; status: string }>(
    "select expires_at, retired_at, status from assets where org_id = $1 and kind = any($2::text[]) and expires_at < $3",
    [a.orgId, ['vpn_access', 'firewall_rule', 'access'], ctx.now],
  );
  const onTime = temp.filter((x) => x.retired_at && x.retired_at <= x.expires_at).length;
  const late = temp.filter((x) => x.retired_at && x.retired_at > x.expires_at).length;
  const stillOpen = temp.filter((x) => x.status === 'active').length;

  const routed = await ctx.db.query<{ total: number; right: number; planned: number }>(
    'select count(*)::int as total, count(*) filter (where misroute_count = 0)::int as right, count(*) filter (where reassign_count > 0 and misroute_count = 0)::int as planned from tickets where org_id = $1 and created_at > $2',
    [a.orgId, since],
  );

  const waitingWos = await ctx.db.query<{ team_id: string; n: number; oldest: Date }>(
    "select team_id, count(*)::int as n, min(coalesce(started_at, ready_at)) as oldest from work_orders w join tickets t on t.id = w.ticket_id where w.org_id = $1 and w.status in ('ready','in_progress') and t.status not in ('cancelled','rejected') group by team_id order by oldest",
    [a.orgId],
  );
  const pendingAps = await ctx.db.query<ApprovalRow & { t_number: number }>(
    "select ap.*, t.number as t_number from approvals ap join tickets t on t.id = ap.ticket_id where ap.org_id = $1 and ap.status = 'pending' order by ap.activated_at",
    [a.orgId],
  );
  const lateControls = await ctx.db.query<ControlRow & { t_number: number }>(
    "select c.*, t.number as t_number from controls c join tickets t on t.id = c.ticket_id where c.org_id = $1 and c.status in ('pending','failed') and t.status = 'validating' order by c.created_at",
    [a.orgId],
  );
  const assetsAll = await ctx.db.query<AssetRow>("select * from assets where org_id = $1 and status = 'active'", [a.orgId]);
  const ownerless = assetsAll.filter((x) => !x.owner_id || !dir.users.get(x.owner_id)?.active);
  const drifted = assetsAll.map((x) => ({ x, d: drift(x, ctx.now) })).filter((r) => r.d.length);
  const volume = await ctx.db.query<{ family: string; n: number; open: number }>(
    "select type_snapshot->>'family' as family, count(*)::int as n, count(*) filter (where status in ('new','awaiting_approval','waiting_requester','in_progress','validating'))::int as open from tickets where org_id = $1 and created_at > $2 group by 1 order by 2 desc",
    [a.orgId, since],
  );

  return {
    window: '90 gün',
    delivery: {
      count: all.length,
      medianHours: all.length ? h(pct(all, 50)!) : null,
      p90Hours: all.length ? h(pct(all, 90)!) : null,
      phases: {
        approval: phases.approval.length ? h(pct(phases.approval, 50)!) : null,
        technical: phases.technical.length ? h(pct(phases.technical, 50)!) : null,
        validation: phases.validation.length ? h(pct(phases.validation, 50)!) : null,
      },
      byType: [...byType.entries()].map(([type, v]) => ({ type, count: v.length, medianHours: h(pct(v, 50)!), p90Hours: h(pct(v, 90)!) })).sort((x, y) => y.count - x.count),
    },
    evidence: { total: evidenceTotal, full: evidenceFull, waived: evidenceWaived, rate: evidenceTotal ? Math.round((evidenceFull / evidenceTotal) * 100) : null },
    tempAccess: { expired: temp.length, onTime, late, stillOpen, rate: temp.length ? Math.round((onTime / temp.length) * 100) : null },
    routing: { total: routed[0]?.total ?? 0, right: routed[0]?.right ?? 0, planned: routed[0]?.planned ?? 0, rate: routed[0]?.total ? Math.round((routed[0].right / routed[0].total) * 100) : null },
    waitingByTeam: waitingWos.map((w) => ({ team: teamLabel(dir, w.team_id), count: w.n, oldest: w.oldest })),
    pendingApprovals: pendingAps.map((p) => ({ ref: ref(p.t_number), number: p.t_number, label: p.label, who: approverLabel(dir, p), since: p.activated_at })),
    lateControls: lateControls.map((c) => ({ ref: ref(c.t_number), number: c.t_number, label: c.label, team: teamLabel(dir, c.team_id), since: c.created_at })),
    ownerless: ownerless.map((x) => ({ id: x.id, code: x.code, name: x.name, owner: userLabel(dir, x.owner_id) || null })),
    drift: drifted.map(({ x, d }) => ({ id: x.id, code: x.code, name: x.name, items: d })),
    volume,
  };
}

// ---- genel bakış ve bildirimler ---------------------------------------------------------------

export async function home(ctx: Ctx) {
  const a = ctx.actor;
  const [mine, queue, inbox, obl] = await Promise.all([listTickets(ctx, 'mine'), a.teamIds.length ? workQueue(ctx, 'team') : Promise.resolve({ items: [] }), approvalsInbox(ctx), obligations(ctx, 30)]);
  const visibleOpen = await ctx.db.query<{ n: number; overdue: number; approval: number }>(
    `select count(*)::int as n, count(*) filter (where t.due_at < $6)::int as overdue, count(*) filter (where t.status = 'awaiting_approval')::int as approval
     from tickets t where ${visibilitySql('t')} and t.status in ('new','awaiting_approval','waiting_requester','in_progress','validating')`,
    [...visibilityParams(a), ctx.now],
  );
  const week = await ctx.db.query<{ n: number }>(`select count(*)::int as n from tickets t where ${visibilitySql('t')} and t.resolved_at > $6`, [...visibilityParams(a), new Date(ctx.now.getTime() - 7 * 86400_000)]);
  const myWork = queue.items.filter((i) => i.column !== 'done' && (i.assigneeId === a.id || !i.assigneeId) && i.status !== 'blocked');
  return {
    kpis: { open: visibleOpen[0]?.n ?? 0, overdue: visibleOpen[0]?.overdue ?? 0, awaitingApproval: visibleOpen[0]?.approval ?? 0, deliveredWeek: week[0]?.n ?? 0 },
    myRequests: mine.filter((t) => OPEN_STATUSES.includes(t.status as Status) || t.status === 'resolved').slice(0, 6),
    myWork: myWork.slice(0, 8),
    approvals: inbox.filter((x) => x.status === 'pending'),
    obligations: obl.filter((o) => o.canManage).slice(0, 6),
  };
}

export async function notifications(ctx: Ctx) {
  const a = ctx.actor;
  const out: { id: string; title: string; body: string; at: Date | null; tone: 'warn' | 'info' | 'neg' | 'pos'; href: string }[] = [];
  const pending = await ctx.db.query<{ id: string; label: string; activated_at: Date; number: number; title: string }>(
    `select ap.id, ap.label, ap.activated_at, t.number, t.title from approvals ap join tickets t on t.id = ap.ticket_id
     where ap.org_id = $1 and ap.status = 'pending' and (ap.approver_id = $2 or ap.role = any($3::text[])) and t.requester_id <> $2 and t.opened_by_id <> $2 order by ap.activated_at limit 5`,
    [a.orgId, a.id, a.roles],
  );
  for (const p of pending) out.push({ id: 'ap' + p.id, title: `Onayınız bekleniyor: ${ref(p.number)}`, body: `${p.label} · ${p.title}`, at: p.activated_at, tone: 'warn', href: '/onaylar' });
  const waiting = await ctx.db.query<{ number: number; waiting_reason: string | null; status_since: Date }>(
    "select number, waiting_reason, status_since from tickets where org_id = $1 and status = 'waiting_requester' and (requester_id = $2 or opened_by_id = $2) limit 5",
    [a.orgId, a.id],
  );
  for (const w of waiting) out.push({ id: 'w' + w.number, title: `${ref(w.number)} için bilgi isteniyor`, body: w.waiting_reason ?? '', at: w.status_since, tone: 'info', href: `/talepler/${w.number}` });
  const soon = await ctx.db.query<{ id: string; code: string; name: string; expires_at: Date }>(
    'select id, code, name, expires_at from assets where org_id = $1 and owner_id = $2 and status = $3 and expires_at < $4 order by expires_at limit 5',
    [a.orgId, a.id, 'active', new Date(ctx.now.getTime() + 14 * 86400_000)],
  );
  for (const s of soon)
    out.push({ id: 'o' + s.id, title: `${s.code} süresi ${s.expires_at < ctx.now ? 'doldu' : 'doluyor'}`, body: `${s.name} · yenile ya da kaldır`, at: s.expires_at, tone: s.expires_at < ctx.now ? 'neg' : 'warn', href: '/yukumlulukler' });
  return out;
}

export async function counts(ctx: Ctx) {
  const a = ctx.actor;
  const [ap] = await ctx.db.query<{ n: number }>(
    `select count(*)::int as n from approvals ap join tickets t on t.id = ap.ticket_id where ap.org_id = $1 and ap.status = 'pending' and (ap.approver_id = $2 or ap.role = any($3::text[])) and t.requester_id <> $2 and t.opened_by_id <> $2`,
    [a.orgId, a.id, a.roles],
  );
  const [wq] = await ctx.db.query<{ n: number }>("select count(*)::int as n from work_orders where org_id = $1 and team_id = any($2::text[]) and status in ('ready','in_progress')", [a.orgId, a.teamIds]);
  const [mine] = await ctx.db.query<{ n: number }>(
    "select count(*)::int as n from tickets where org_id = $1 and (requester_id = $2 or opened_by_id = $2) and status in ('new','awaiting_approval','waiting_requester','in_progress','validating','resolved')",
    [a.orgId, a.id],
  );
  return { approvals: ap?.n ?? 0, queue: wq?.n ?? 0, mine: mine?.n ?? 0 };
}
