/** API yanıt şekilleri (yalnız arayüzün kullandığı alanlar). Kaynak: apps/api/src/domain/views.ts */

export type Me = {
  product: string;
  org: string;
  mfaPending: boolean;
  user: { id: string; name: string; email: string; title: string | null; roles: string[]; teams: { id: string; key: string; name: string }[]; mfa: boolean };
  mfaEnrollmentRequired: boolean;
  demo: boolean;
};
export type Counts = { approvals: number; queue: number; mine: number };
export type NoticeRow = { id: string; title: string; body: string; at: string | null; tone: "warn" | "info" | "neg" | "pos"; href: string };

export type NextStep = { kind: string; who: string; text: string; since: string | null };
export type TicketRow = {
  id: string; number: number; ref: string; title: string; type: string; family: string; status: string; statusLabel: string; priority: string;
  ownerTeam: string; assignee: string | null; requester: string; openedBy: string; customer: string | null; source: string;
  createdAt: string; updatedAt: string; dueAt: string | null; overdue: boolean; next: NextStep; progress: { done: number; total: number } | null;
};

export type FieldDef = {
  key: string; label: string; type: "text" | "textarea" | "select" | "number" | "date" | "bool" | "user"; required?: boolean; options?: string[];
  min?: number; max?: number; help?: string; showIf?: Cond; scope?: boolean;
};
export type Cond = { field: string; equals?: string | number | boolean; notEquals?: string | number | boolean; in?: string[]; gt?: number };

export type TicketDetail = {
  view: "staff" | "requester";
  ticket: TicketRow & {
    description: string | null; requesterTitle: string | null; waitingReason: string | null; scopeVersion: number; expiresAt: string | null;
    externalRef: string | null; statusSince: string; resolvedAt: string | null;
    fields: { key: string; label: string; value: string; scope: boolean }[];
    rawFields?: Record<string, unknown>; formFields?: FieldDef[];
  };
  summary: string;
  approvals: { id: string; label: string; approver: string; status: string; reason: string | null; decidedBy: string | null; decidedAt: string | null; activatedAt: string | null; scopeVersion: number; canDecide: boolean }[];
  workOrders: WorkOrder[];
  controls: { id: string; label: string; expected: string; team: string; status: string; observed: string | null; source: string | null; evidence: string | null; checkedAt: string | null; checkedBy: string | null; canAct: boolean; canWaive: boolean }[];
  assets: { id: string; code: string; name: string; kind: string; status: string; expires_at: string | null }[];
  linkedWork: { ref: string; title: string; status: string; team: string; ticket: string | null }[];
  scopes: { version: number; fields: Record<string, unknown>; reason: string | null; by: string; at: string }[];
  scopeDiff: { key: string; before: unknown; after: unknown }[];
  timeline: { id: string; type: "event" | "comment"; kind: string; text: string; internal: boolean; actor: string; at: string }[];
  permissions: Record<"owner" | "requester" | "staff" | "canClaim" | "canResolve" | "canAccept" | "canReopen" | "canCancel" | "canChangeScope" | "canTransfer" | "canLink" | "canInternal" | "canComment", boolean>;
  members: { id: string; name: string }[];
  teams: { key: string; name: string }[];
};
export type OutputSpec = { key: string; label: string; type?: "text" | "number" };
export type WorkOrder = {
  id: string; number: number; ref: string; title: string; team: string; assignee: string | null; status: string; dependsOn: string[];
  outputSpec: OutputSpec[]; outputs: Record<string, unknown>; inputs: Record<string, unknown>; waitingReason: string | null; result: string | null;
  attempts: number; readyAt: string | null; startedAt: string | null; completedAt: string | null; dueAt: string | null; linkedTickets: number; canAct: boolean;
};

export type QueueItem = {
  id: string; kind: "work_order" | "ticket"; ref: string; title: string; ticketNumber: number; ticketRef: string; ticketTitle: string; team: string;
  teamId: string | null; assignee: string | null; assigneeId: string | null; status: string; column: "todo" | "doing" | "waiting" | "done";
  waitingReason: string | null; since: string; dueAt: string | null; overdue: boolean; priority: string; customer: string | null;
  outputSpec: OutputSpec[]; inputs: Record<string, unknown>; canAct: boolean;
};
export type Queue = { items: QueueItem[]; me: string; teams: { id: string; name: string }[] };

export type ApprovalCard = {
  id: string; label: string; status: string; reason: string | null; decidedAt: string | null; waitingSince: string | null; asRole: string | null;
  ticket: { number: number; ref: string; title: string; type: string; requester: string; openedBy: string; createdAt: string; status: string; priority: string };
  justification: string | null; scope: { key: string; label: string; value: string }[]; scopeVersion: number;
  diff: { label: string; before: string; after: string }[]; changeReason: string | null; risks: string[];
  affected: { code: string; name: string; kind: string }[];
  history: { label: string; status: string; by: string; at: string | null; reason: string | null; scopeVersion: number }[];
};

export type Drift = { key: string; approved: unknown; observed: unknown };
export type AssetRow = {
  id: string; code: string; name: string; kind: string; kindLabel: string; environment: string | null; hostname: string | null; ip: string | null;
  owner: string | null; ownerActive: boolean; team: string; status: string; expiresAt: string | null; originTicket: string | null; originNumber: number | null; drift: Drift[];
};
export type AssetCard = {
  asset: {
    id: string; code: string; name: string; kind: string; kindLabel: string; environment: string | null; hostname: string | null; ip: string | null; service: string | null;
    owner: string | null; ownerActive: boolean; team: string; status: string; expires_at: string | null; approved: Record<string, unknown>; observed: Record<string, unknown>;
    observed_at: string | null; observed_source: string | null; external_id: string | null; created_at: string; retired_at: string | null; canObserve: boolean; canManage: boolean;
  };
  drift: Drift[];
  origin: null | { ref: string; number: number; title: string; requester: string; createdAt: string; justification: string | null; decisions: { label: string; status: string; by: string; at: string }[] };
  controls: { label: string; status: string; observed: string | null; source: string | null; checkedAt: string | null }[];
  related: { ref: string; number: number; title: string; status: string; statusLabel: string }[];
  openWork: { ref: string; title: string; status: string; team: string }[];
};
export type Obligation = {
  id: string; code: string; name: string; kind: string; kindLabel: string; owner: string; ownerActive: boolean; responsible: string; team: string;
  expiresAt: string; expired: boolean; daysLeft: number | null; followup: { ref: string; number: number; statusLabel: string } | null; canManage: boolean;
};

export type Home = {
  kpis: { open: number; overdue: number; awaitingApproval: number; deliveredWeek: number };
  myRequests: TicketRow[]; myWork: QueueItem[]; approvals: ApprovalCard[]; obligations: Obligation[];
};

export type Reports = {
  window: string;
  delivery: { count: number; medianHours: number | null; p90Hours: number | null; phases: { approval: number | null; technical: number | null; validation: number | null }; byType: { type: string; count: number; medianHours: number; p90Hours: number }[] };
  evidence: { total: number; full: number; waived: number; rate: number | null };
  tempAccess: { expired: number; onTime: number; late: number; stillOpen: number; rate: number | null };
  routing: { total: number; right: number; planned: number; rate: number | null };
  waitingByTeam: { team: string; count: number; oldest: string }[];
  pendingApprovals: { ref: string; number: number; label: string; who: string; since: string | null }[];
  lateControls: { ref: string; number: number; label: string; team: string; since: string }[];
  ownerless: { id: string; code: string; name: string; owner: string | null }[];
  drift: { id: string; code: string; name: string; items: Drift[] }[];
  volume: { family: string; n: number; open: number }[];
};

export type CatalogItem = { key: string; name: string; family: string; description: string; icon: string | null; product: string | null; team: string | null; approvals: number; steps: number };
export type CatalogDetail = {
  key: string; name: string; family: string; description: string; version: number;
  spec: { fields: FieldDef[]; approvals: { label: string; when: Cond | null }[]; plan: { title: string; team: string; when: Cond | null }[]; controls: string[]; sla?: { firstResponseHours?: number; resolveHours?: number } | null };
};
export type UserLite = { id: string; name: string; title: string | null; department: string | null };

export type AdminOverview = {
  products: { id: string; key: string; name: string; description: string | null; archived: boolean; team: string | null; owner: string | null }[];
  types: { key: string; name: string; family: string; version: number; active: boolean; spec: { hidden?: boolean; approvals: unknown[]; plan: unknown[]; controls: unknown[] }; product: string | null; team_key: string | null; team: string | null; open: number }[];
  teams: { key: string; name: string; department: string | null; members: number }[];
  rules: { id: string; position: number; name: string; conditions: Record<string, string | undefined>; active: boolean; team: string }[];
  clients: { id: string; name: string; key_prefix: string; created_at: string; last_used_at: string | null; revoked_at: string | null }[];
  connectors: { id: string; kind: string; name: string; mode: string; status: string; last_success_at: string | null; last_error: string | null; blind_spots: string | null }[];
  users: { id: string; name: string; email: string; title: string | null; roles: string[]; active: boolean; totp_enabled: boolean }[];
  roles: Record<string, string>;
};
export type AuditRow = { id: string; at: string; actor_label: string | null; action: string; object_type: string | null; object_id: string | null; outcome: string; reason: string | null; data: unknown; request_id: string | null; ip: string | null; hash: string };
