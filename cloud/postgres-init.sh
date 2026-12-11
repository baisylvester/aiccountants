#!/bin/sh
set -eu
# Runs only when this cloud deployment creates a fresh PostgreSQL volume.
psql --username "$POSTGRES_USER" --dbname "$POSTGRES_DB" --set=ON_ERROR_STOP=1 \
  --set=app_password="$APP_DB_PASSWORD" --set=migration_password="$MIGRATION_DB_PASSWORD" <<'SQL'
CREATE ROLE aicc_migrator LOGIN PASSWORD :'migration_password' NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION;
CREATE ROLE aicc_app LOGIN PASSWORD :'app_password' NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION;
REVOKE CREATE ON SCHEMA public FROM PUBLIC;
REVOKE CONNECT ON DATABASE aiccountants FROM PUBLIC;
GRANT CONNECT ON DATABASE aiccountants TO aicc_migrator, aicc_app;
ALTER SCHEMA public OWNER TO aicc_migrator;
GRANT USAGE ON SCHEMA public TO aicc_app;
ALTER DEFAULT PRIVILEGES FOR ROLE aicc_migrator IN SCHEMA public GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO aicc_app;
ALTER DEFAULT PRIVILEGES FOR ROLE aicc_migrator IN SCHEMA public GRANT USAGE, SELECT ON SEQUENCES TO aicc_app;
SQL
