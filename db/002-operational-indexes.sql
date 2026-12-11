CREATE INDEX IF NOT EXISTS run_events_run_id ON run_events(run_id,id);
CREATE INDEX IF NOT EXISTS sessions_user_id ON sessions(user_id);
CREATE INDEX IF NOT EXISTS sessions_expiration ON sessions(expires_at);
CREATE INDEX IF NOT EXISTS oauth_states_expiration ON oauth_states(expires_at);
CREATE INDEX IF NOT EXISTS users_org_id ON users(org_id);
CREATE INDEX IF NOT EXISTS runs_entity_active ON runs(entity_id,org_id) WHERE status IN ('queued','running','retrying');
