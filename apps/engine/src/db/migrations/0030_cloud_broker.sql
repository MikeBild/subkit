CREATE TABLE cloud_broker_instances (
  id uuid PRIMARY KEY,
  signing_public_key jsonb NOT NULL,
  transport_public_key jsonb NOT NULL,
  revoked_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE cloud_broker_deliveries (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  instance_id uuid NOT NULL REFERENCES cloud_broker_instances(id) ON DELETE CASCADE,
  provider text NOT NULL,
  envelope jsonb NOT NULL,
  nonce_sha256 text NOT NULL,
  consumed_at timestamptz,
  expires_at timestamptz NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX cloud_broker_deliveries_instance_expires_idx ON cloud_broker_deliveries(instance_id, expires_at);
CREATE UNIQUE INDEX cloud_broker_deliveries_nonce_key ON cloud_broker_deliveries(nonce_sha256);
