ALTER TABLE choir_resources ADD COLUMN IF NOT EXISTS upload_state text NOT NULL DEFAULT 'ready' CHECK (upload_state IN ('pending','ready','failed'));
ALTER TABLE choir_resources ADD COLUMN IF NOT EXISTS created_by text;
ALTER TABLE choir_resources ADD COLUMN IF NOT EXISTS sha256 text;
CREATE INDEX IF NOT EXISTS choir_resources_upload_state ON choir_resources(upload_state,status);
