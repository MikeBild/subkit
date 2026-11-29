import type { Executor, llmConnections } from "../../db/index.ts";
import {
  createSecretVersion,
  readSecretVersion,
  revokeSecretVersion,
} from "../../runtime-config/index.ts";

type Profile = typeof llmConnections.$inferSelect.transport;
const fields = ["ca_secret", "client_cert_secret", "client_key_secret"] as const;
type Field = (typeof fields)[number];

export interface ConnectionTlsInput {
  proxy_url?: string | undefined;
  ca_pem?: string | undefined;
  client?: { certificate_pem: string; key_pem: string } | undefined;
}

function checkedRef(tenantId: string, id: string, field: Field, profile: Profile) {
  const ref = profile[field];
  const name = `tenants.${tenantId}.settings.llm.connections.${id}.${field}`;
  if (ref && ref.name !== name)
    throw new Error("AI transport credential does not belong to this connection");
  return { ref, name };
}

export async function replaceConnectionTls(
  db: Executor,
  tenantId: string,
  id: string,
  actorId: string | null,
  current: Profile,
  input: ConnectionTlsInput,
): Promise<Profile> {
  const profile: Profile = input.proxy_url ? { proxy_url: input.proxy_url } : {};
  const values = {
    ca_secret: input.ca_pem,
    client_cert_secret: input.client?.certificate_pem,
    client_key_secret: input.client?.key_pem,
  };
  for (const field of fields) {
    const { name } = checkedRef(tenantId, id, field, current);
    const value = values[field];
    if (value) {
      const secret = await createSecretVersion(db, { name, value, created_by: actorId });
      profile[field] = { name, version: secret.version };
    } else delete profile[field];
  }
  return profile;
}

export async function revokeConnectionTls(
  db: Executor,
  tenantId: string,
  id: string,
  profile: Profile,
) {
  for (const field of fields) {
    const { ref } = checkedRef(tenantId, id, field, profile);
    if (ref) await revokeSecretVersion(db, ref);
  }
}

export async function readConnectionTls(
  db: Executor,
  tenantId: string,
  id: string,
  profile: Profile,
) {
  const material = await Promise.all(
    fields.map(async (field) => {
      const { ref } = checkedRef(tenantId, id, field, profile);
      if (!ref) return null;
      const value = await readSecretVersion(db, ref.name, ref.version);
      if (!value) throw new Error("AI transport credential is unavailable");
      return value;
    }),
  );
  return {
    ...profile,
    ca: material[0] ?? null,
    cert: material[1] ?? null,
    key: material[2] ?? null,
  };
}
