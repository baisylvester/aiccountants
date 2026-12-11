CREATE TABLE IF NOT EXISTS organizations (
  id uuid PRIMARY KEY, name text NOT NULL, auto_audit boolean NOT NULL DEFAULT false,
  slack_channel text NOT NULL DEFAULT '', notify_slack boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS users (
  id uuid PRIMARY KEY, org_id uuid NOT NULL REFERENCES organizations(id), email text NOT NULL UNIQUE,
  password_hash text NOT NULL, created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS sessions (
  token_hash text PRIMARY KEY, user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  expires_at timestamptz NOT NULL
);
CREATE TABLE IF NOT EXISTS login_attempts (key text PRIMARY KEY, attempts integer NOT NULL DEFAULT 0, reset_at timestamptz NOT NULL);
CREATE TABLE IF NOT EXISTS entities (
  id uuid PRIMARY KEY, org_id uuid NOT NULL REFERENCES organizations(id), name text NOT NULL,
  ledger_name text NOT NULL, realm_id text NOT NULL DEFAULT '', currency text NOT NULL DEFAULT 'USD',
  archive_folder text NOT NULL DEFAULT '', variance_threshold numeric NOT NULL DEFAULT 5,
  UNIQUE(org_id, name)
);
CREATE TABLE IF NOT EXISTS connections (
  id uuid PRIMARY KEY, org_id uuid NOT NULL REFERENCES organizations(id), provider text NOT NULL,
  account_key text NOT NULL DEFAULT '', label text NOT NULL, token_ciphertext text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE(org_id, provider, account_key)
);
CREATE TABLE IF NOT EXISTS oauth_states (
  state_hash text PRIMARY KEY, user_id uuid NOT NULL REFERENCES users(id), org_id uuid NOT NULL REFERENCES organizations(id),
  provider text NOT NULL, expires_at timestamptz NOT NULL
);
CREATE TABLE IF NOT EXISTS runs (
  id uuid PRIMARY KEY, org_id uuid NOT NULL REFERENCES organizations(id), user_id uuid NOT NULL REFERENCES users(id),
  entity_id uuid NOT NULL REFERENCES entities(id), agent_id text NOT NULL,
  status text NOT NULL CHECK(status IN ('queued','running','retrying','completed','failed','cancelled')),
  mode text NOT NULL CHECK(mode IN ('demo','live')), params jsonb NOT NULL, request_key uuid NOT NULL,
  cancel_requested boolean NOT NULL DEFAULT false, parent_run_id uuid REFERENCES runs(id),
  report jsonb, error text, created_at timestamptz NOT NULL DEFAULT now(), started_at timestamptz, finished_at timestamptz,
  UNIQUE(org_id, request_key), UNIQUE(parent_run_id, agent_id)
);
CREATE INDEX IF NOT EXISTS runs_org_created ON runs(org_id, created_at DESC);
CREATE INDEX IF NOT EXISTS runs_status ON runs(status);
CREATE TABLE IF NOT EXISTS run_events (
  id bigserial PRIMARY KEY, run_id uuid NOT NULL REFERENCES runs(id) ON DELETE CASCADE,
  message text NOT NULL, created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS run_side_effects (
  run_id uuid NOT NULL REFERENCES runs(id), kind text NOT NULL, created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY(run_id,kind)
);
CREATE TABLE IF NOT EXISTS service_heartbeats (name text PRIMARY KEY, mode text NOT NULL, seen_at timestamptz NOT NULL DEFAULT now());
CREATE TABLE IF NOT EXISTS schema_migrations (name text PRIMARY KEY, applied_at timestamptz NOT NULL DEFAULT now());
