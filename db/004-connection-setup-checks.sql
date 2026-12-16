CREATE TABLE IF NOT EXISTS connection_setup_checks (
  org_id uuid NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  provider text NOT NULL CHECK (provider IN ('quickbooks','google','slack')),
  registration boolean NOT NULL DEFAULT false,
  redirect boolean NOT NULL DEFAULT false,
  permissions boolean NOT NULL DEFAULT false,
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (org_id, provider)
);
