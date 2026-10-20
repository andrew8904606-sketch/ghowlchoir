CREATE TABLE IF NOT EXISTS choir_officers (
 user_id text PRIMARY KEY, department text NOT NULL, active boolean NOT NULL DEFAULT true,
 is_admin boolean NOT NULL DEFAULT false, valid_until timestamptz NOT NULL
);
CREATE TABLE IF NOT EXISTS choir_resources (
 id text PRIMARY KEY, title text NOT NULL, summary text NOT NULL DEFAULT '',
 category text NOT NULL CHECK(category IN ('archive','score','handbook')),
 department text NOT NULL, academic_year text NOT NULL, version text NOT NULL,
 status text NOT NULL DEFAULT 'draft' CHECK(status IN ('draft','published','withdrawn')),
 preview_mode text NOT NULL DEFAULT 'none' CHECK(preview_mode IN ('none','pdf')),
 preview_current boolean NOT NULL DEFAULT false,
 filename text NOT NULL, storage_key text NOT NULL UNIQUE, preview_storage_key text,
 mime text NOT NULL, bytes bigint NOT NULL DEFAULT 0, updated_at timestamptz NOT NULL DEFAULT now(),
 CHECK(category <> 'score' OR (preview_mode='none' AND preview_storage_key IS NULL))
);
CREATE TABLE IF NOT EXISTS choir_resource_history (
 id bigserial PRIMARY KEY, resource_id text NOT NULL, snapshot jsonb NOT NULL,
 actor_id text NOT NULL, created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS choir_audit (
 id bigserial PRIMARY KEY, actor_id text NOT NULL, resource_id text, action text NOT NULL,
 outcome text NOT NULL, created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS choir_resources_scope ON choir_resources(department,status);
CREATE TABLE IF NOT EXISTS choir_session_activity (
 session_id text PRIMARY KEY, last_seen timestamptz NOT NULL
);
