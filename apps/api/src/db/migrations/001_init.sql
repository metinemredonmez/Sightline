-- Sightline çekirdek şeması. Her iş kaydı bir kuruma (org) aittir; sorgular org_id ile sınırlanır (AZ-02).

create table orgs (
  id text primary key,
  name text not null,
  slug text not null unique,
  created_at timestamptz not null default now()
);

create table users (
  id text primary key,
  org_id text not null references orgs(id),
  email text not null unique,
  name text not null,
  title text,
  department text,
  password_hash text,
  roles text[] not null default '{}',
  manager_id text references users(id),
  active boolean not null default true,
  is_service boolean not null default false,
  totp_secret text,
  totp_enabled boolean not null default false,
  totp_last_step integer,
  created_at timestamptz not null default now()
);

create table teams (
  id text primary key,
  org_id text not null references orgs(id),
  key text not null,
  name text not null,
  department text,
  lead_id text references users(id),
  unique (org_id, key)
);

create table team_members (
  team_id text not null references teams(id),
  user_id text not null references users(id),
  primary key (team_id, user_id)
);

create table products (
  id text primary key,
  org_id text not null references orgs(id),
  key text not null,
  name text not null,
  description text,
  owner_id text references users(id),
  default_team_id text references teams(id),
  archived boolean not null default false,
  created_at timestamptz not null default now(),
  unique (org_id, key)
);

create table request_types (
  id text primary key,
  org_id text not null references orgs(id),
  product_id text references products(id),
  key text not null,
  name text not null,
  family text not null,
  description text not null default '',
  icon text,
  version integer not null default 1,
  owner_team_id text references teams(id),
  spec jsonb not null,
  keywords text[] not null default '{}',
  active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (org_id, key)
);

create table routing_rules (
  id text primary key,
  org_id text not null references orgs(id),
  position integer not null,
  name text not null,
  conditions jsonb not null,
  team_id text not null references teams(id),
  active boolean not null default true
);

create table counters (
  org_id text not null,
  name text not null,
  value integer not null,
  primary key (org_id, name)
);

create table tickets (
  id text primary key,
  org_id text not null references orgs(id),
  number integer not null,
  type_id text not null references request_types(id),
  type_version integer not null,
  type_snapshot jsonb not null,
  product_id text references products(id),
  title text not null,
  description text not null default '',
  requester_id text not null references users(id),
  opened_by_id text not null references users(id),
  customer text,
  source text not null default 'portal',
  external_ref text,
  api_client_id text,
  owner_team_id text references teams(id),
  assignee_id text references users(id),
  priority text not null default 'P3',
  status text not null,
  status_since timestamptz not null,
  waiting_reason text,
  fields jsonb not null default '{}',
  scope_version integer not null default 1,
  reassign_count integer not null default 0,
  misroute_count integer not null default 0,
  followup_of text references tickets(id),
  due_at timestamptz,
  expires_at timestamptz,
  first_response_at timestamptz,
  created_at timestamptz not null,
  updated_at timestamptz not null,
  resolved_at timestamptz,
  closed_at timestamptz,
  unique (org_id, number)
);
create index tickets_org_status on tickets (org_id, status);
create index tickets_requester on tickets (requester_id);

create table ticket_scopes (
  ticket_id text not null references tickets(id),
  version integer not null,
  fields jsonb not null,
  reason text,
  created_by text references users(id),
  created_at timestamptz not null,
  primary key (ticket_id, version)
);

create table approvals (
  id text primary key,
  org_id text not null references orgs(id),
  ticket_id text not null references tickets(id),
  seq integer not null,
  step_key text not null,
  label text not null,
  kind text not null,
  approver_id text references users(id),
  role text,
  risk text,
  scope_version integer not null,
  status text not null,
  reason text,
  decided_by text references users(id),
  decided_at timestamptz,
  activated_at timestamptz,
  created_at timestamptz not null
);
create index approvals_ticket on approvals (ticket_id);
create index approvals_pending on approvals (org_id, status);

create table work_orders (
  id text primary key,
  org_id text not null references orgs(id),
  number integer not null,
  ticket_id text not null references tickets(id),
  plan_key text not null,
  title text not null,
  team_id text not null references teams(id),
  assignee_id text references users(id),
  status text not null,
  depends_on text[] not null default '{}',
  output_spec jsonb not null default '[]',
  outputs jsonb not null default '{}',
  inputs jsonb not null default '{}',
  public_note text,
  waiting_reason text,
  result text,
  attempts integer not null default 0,
  due_at timestamptz,
  ready_at timestamptz,
  started_at timestamptz,
  completed_at timestamptz,
  created_at timestamptz not null,
  unique (org_id, number)
);
create index work_orders_ticket on work_orders (ticket_id);
create index work_orders_team on work_orders (team_id, status);

create table ticket_links (
  ticket_id text not null references tickets(id),
  work_order_id text not null references work_orders(id),
  created_by text references users(id),
  created_at timestamptz not null,
  primary key (ticket_id, work_order_id)
);

create table assets (
  id text primary key,
  org_id text not null references orgs(id),
  code text not null,
  name text not null,
  kind text not null,
  environment text,
  hostname text,
  ip text,
  service text,
  owner_id text references users(id),
  team_id text references teams(id),
  origin_ticket_id text references tickets(id),
  external_id text,
  approved jsonb not null default '{}',
  observed jsonb not null default '{}',
  observed_at timestamptz,
  observed_source text,
  expires_at timestamptz,
  status text not null default 'active',
  retired_at timestamptz,
  followup_ticket_id text references tickets(id),
  created_at timestamptz not null,
  unique (org_id, code)
);

create table controls (
  id text primary key,
  org_id text not null references orgs(id),
  ticket_id text not null references tickets(id),
  asset_id text references assets(id),
  key text not null,
  label text not null,
  expected text not null,
  team_id text references teams(id),
  status text not null,
  observed text,
  source text,
  evidence text,
  checked_at timestamptz,
  checked_by text references users(id),
  created_at timestamptz not null
);
create index controls_ticket on controls (ticket_id);

create table comments (
  id text primary key,
  org_id text not null references orgs(id),
  ticket_id text not null references tickets(id),
  author_id text not null references users(id),
  visibility text not null,
  body text not null,
  created_at timestamptz not null
);
create index comments_ticket on comments (ticket_id);

create table ticket_events (
  id bigserial primary key,
  org_id text not null references orgs(id),
  ticket_id text not null references tickets(id),
  actor_id text references users(id),
  kind text not null,
  summary text not null,
  public boolean not null default false,
  data jsonb not null default '{}',
  created_at timestamptz not null
);
create index ticket_events_ticket on ticket_events (ticket_id);

create table sessions (
  id text primary key,
  user_id text not null references users(id),
  org_id text not null references orgs(id),
  mfa_pending boolean not null default false,
  created_at timestamptz not null default now(),
  last_seen_at timestamptz not null default now(),
  expires_at timestamptz not null,
  revoked_at timestamptz,
  ip text,
  user_agent text
);
create index sessions_user on sessions (user_id);

create table login_attempts (
  key text primary key,
  failures integer not null default 0,
  window_start timestamptz not null default now(),
  locked_until timestamptz
);

create table api_clients (
  id text primary key,
  org_id text not null references orgs(id),
  name text not null,
  key_hash text not null unique,
  key_prefix text not null,
  service_user_id text not null references users(id),
  created_by text references users(id),
  created_at timestamptz not null default now(),
  last_used_at timestamptz,
  revoked_at timestamptz
);

create table inbound_events (
  id text primary key,
  org_id text not null references orgs(id),
  client_id text not null references api_clients(id),
  event_id text not null,
  external_ref text,
  ticket_id text references tickets(id),
  response jsonb not null,
  created_at timestamptz not null default now(),
  unique (client_id, event_id)
);

create table connectors (
  id text primary key,
  org_id text not null references orgs(id),
  kind text not null,
  name text not null,
  mode text not null default 'simulation',
  status text not null,
  last_success_at timestamptz,
  last_error text,
  blind_spots text
);

create table audit_log (
  id bigserial primary key,
  org_id text,
  at timestamptz not null,
  actor_id text,
  actor_label text,
  action text not null,
  object_type text,
  object_id text,
  outcome text not null default 'ok',
  reason text,
  data jsonb not null default '{}',
  request_id text,
  ip text,
  prev_hash text not null,
  hash text not null
);
