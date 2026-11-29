ALTER TABLE llm_connections ADD COLUMN transport jsonb NOT NULL DEFAULT '{}'::jsonb;
