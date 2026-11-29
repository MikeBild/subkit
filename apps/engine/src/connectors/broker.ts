import { webcrypto } from "node:crypto";
import { readJsonBody } from "@shared/read-json-body.ts";
import { z } from "zod";
import { upsertCredential } from "../credentials/index.ts";
import { decryptSecret, encryptSecret } from "../crypto/index.ts";
import type { Db, Executor } from "../db/index.ts";
import { brokerProviderSlugs } from "./cloud-broker.ts";
import {
  clearBrokerInstanceSetting,
  markBrokerCredential,
  readBrokerInstanceSetting,
  writeBrokerInstanceSetting,
} from "./persistence/broker-instance.ts";

export { BROKER_INSTANCE_SETTING } from "./persistence/broker-instance.ts";

const KEY_AAD = "subkit:cloud-broker:instance-signing-key:v1";

export { brokerProviderSlugs } from "./cloud-broker.ts";
export type BrokerProviderSlug = (typeof brokerProviderSlugs)[number];

const PublicKeySchema = z.object({
  kty: z.literal("EC"),
  crv: z.literal("P-256"),
  x: z.string().min(1),
  y: z.string().min(1),
});

const StoredInstanceSchema = z.object({
  version: z.literal(2),
  broker_url: z.string().url(),
  instance_id: z.string().uuid(),
  public_key: PublicKeySchema,
  private_key: z.object({ ciphertext: z.string(), iv: z.string(), auth_tag: z.string() }),
  transport_public_key: PublicKeySchema,
  transport_private_key: z.object({ ciphertext: z.string(), iv: z.string(), auth_tag: z.string() }),
  registered_at: z.string().datetime(),
});

const RegisterResponseSchema = z.object({ instance_id: z.string().uuid() });
export const BrokerDeliverySchema = z.object({
  delivery_id: z.string().uuid(),
  provider: z.enum(brokerProviderSlugs),
  ephemeral_public_key: PublicKeySchema,
  ciphertext: z.string().min(1),
  iv: z.string().min(1),
  auth_tag: z.string().min(1),
});
const OAuthStartResponseSchema = z.object({
  authorization_url: z.string().url(),
  state: z.string().uuid(),
});
const BrokerDeliveryStatusSchema = z.object({ status: z.enum(["pending", "ready"]) });

export type BrokerInstance = Omit<z.infer<typeof StoredInstanceSchema>, "private_key">;

export class BrokerRegistrationError extends Error {
  constructor(
    public readonly code: "invalid_broker_url" | "broker_unavailable" | "broker_response_invalid",
  ) {
    super(
      code === "invalid_broker_url"
        ? "broker URL must be an HTTPS origin"
        : "cloud broker registration failed",
    );
    this.name = "BrokerRegistrationError";
  }
}

function normalizedBrokerUrl(value: string): string {
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    throw new BrokerRegistrationError("invalid_broker_url");
  }
  if (
    url.protocol !== "https:" ||
    url.username ||
    url.password ||
    url.pathname !== "/" ||
    url.search ||
    url.hash
  )
    throw new BrokerRegistrationError("invalid_broker_url");
  return url.origin;
}

function encoded(payload: Uint8Array): string {
  return Buffer.from(payload).toString("base64url");
}

async function newKeyPair() {
  const pair = await webcrypto.subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, true, [
    "sign",
    "verify",
  ]);
  const public_key = PublicKeySchema.parse(await webcrypto.subtle.exportKey("jwk", pair.publicKey));
  const private_key = await webcrypto.subtle.exportKey("jwk", pair.privateKey);
  return { public_key, private_key };
}

async function newTransportKeyPair() {
  const pair = await webcrypto.subtle.generateKey({ name: "ECDH", namedCurve: "P-256" }, true, [
    "deriveBits",
  ]);
  return {
    public_key: PublicKeySchema.parse(await webcrypto.subtle.exportKey("jwk", pair.publicKey)),
    private_key: await webcrypto.subtle.exportKey("jwk", pair.privateKey),
  };
}

async function sign(privateKey: JsonWebKey, data: string): Promise<string> {
  const key = await webcrypto.subtle.importKey(
    "jwk",
    privateKey,
    { name: "ECDSA", namedCurve: "P-256" },
    false,
    ["sign"],
  );
  return encoded(
    new Uint8Array(
      await webcrypto.subtle.sign({ name: "ECDSA", hash: "SHA-256" }, key, Buffer.from(data)),
    ),
  );
}

function encryptPrivateKey(private_key: JsonWebKey) {
  const encrypted = encryptSecret(JSON.stringify(private_key), KEY_AAD);
  return {
    ciphertext: encoded(encrypted.ciphertext),
    iv: encoded(encrypted.iv),
    auth_tag: encoded(encrypted.auth_tag),
  };
}

function decryptPrivateKey(value: z.infer<typeof StoredInstanceSchema>["private_key"]): JsonWebKey {
  return JSON.parse(
    decryptSecret(
      {
        ciphertext: Buffer.from(value.ciphertext, "base64url"),
        iv: Buffer.from(value.iv, "base64url"),
        auth_tag: Buffer.from(value.auth_tag, "base64url"),
      },
      KEY_AAD,
    ),
  ) as JsonWebKey;
}

export async function readBrokerInstance(db: Executor): Promise<BrokerInstance | null> {
  const stored = await readStoredInstance(db);
  if (!stored) return null;
  const { private_key: _private_key, ...instance } = stored;
  return instance;
}

async function readStoredInstance(
  db: Executor,
): Promise<z.infer<typeof StoredInstanceSchema> | null> {
  const parsed = StoredInstanceSchema.safeParse(await readBrokerInstanceSetting(db));
  return parsed.success ? parsed.data : null;
}

export async function registerBrokerInstance(input: {
  db: Db;
  broker_url: string;
  fetcher?: (url: string, init: RequestInit) => Promise<Response>;
  now?: Date;
}): Promise<BrokerInstance> {
  const broker_url = normalizedBrokerUrl(input.broker_url);
  const { public_key, private_key } = await newKeyPair();
  const transport = await newTransportKeyPair();
  const encrypted_private_key = encryptPrivateKey(private_key);
  const issued_at = (input.now ?? new Date()).toISOString();
  const nonce = encoded(webcrypto.getRandomValues(new Uint8Array(24)));
  const body = JSON.stringify({
    public_key,
    transport_public_key: transport.public_key,
    issued_at,
    nonce,
  });
  const signature = await sign(private_key, `${issued_at}.${nonce}.${body}`);
  let response: Response;
  try {
    response = await (input.fetcher ?? fetch)(`${broker_url}/v1/cloud-broker/instances/register`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "x-subkit-instance-nonce": nonce,
        "x-subkit-instance-signature": signature,
        "x-subkit-instance-signature-alg": "ES256",
      },
      body,
      redirect: "error",
      signal: AbortSignal.timeout(10_000),
    });
  } catch {
    throw new BrokerRegistrationError("broker_unavailable");
  }
  if (!response.ok) {
    await response.body?.cancel();
    throw new BrokerRegistrationError("broker_unavailable");
  }
  const registered = RegisterResponseSchema.safeParse(await readJsonBody(response));
  if (!registered.success) throw new BrokerRegistrationError("broker_response_invalid");

  const stored = {
    version: 2 as const,
    broker_url,
    instance_id: registered.data.instance_id,
    public_key,
    private_key: encrypted_private_key,
    transport_public_key: transport.public_key,
    transport_private_key: encryptPrivateKey(transport.private_key),
    registered_at: issued_at,
  };
  await writeBrokerInstanceSetting(input.db, stored);
  decryptPrivateKey(stored.private_key);
  const { private_key: _private_key, ...instance } = stored;
  return instance;
}

export async function revokeBrokerInstance(input: {
  db: Db;
  fetcher?: (url: string, init: RequestInit) => Promise<Response>;
  now?: Date;
}): Promise<void> {
  const instance = await readStoredInstance(input.db);
  if (!instance) return;
  const issued_at = (input.now ?? new Date()).toISOString();
  const nonce = encoded(webcrypto.getRandomValues(new Uint8Array(24)));
  const body = JSON.stringify({ instance_id: instance.instance_id, issued_at, nonce });
  const signature = await sign(
    decryptPrivateKey(instance.private_key),
    `${issued_at}.${nonce}.${body}`,
  );
  let response: Response;
  try {
    response = await (input.fetcher ?? fetch)(
      `${instance.broker_url}/v1/cloud-broker/instances/${instance.instance_id}`,
      {
        method: "DELETE",
        headers: {
          "content-type": "application/json",
          "x-subkit-instance-signature": signature,
          "x-subkit-instance-signature-alg": "ES256",
        },
        body,
        redirect: "error",
        signal: AbortSignal.timeout(10_000),
      },
    );
  } catch {
    throw new BrokerRegistrationError("broker_unavailable");
  }
  if (!response.ok) {
    await response.body?.cancel();
    throw new BrokerRegistrationError("broker_unavailable");
  }
  await clearBrokerInstanceSetting(input.db);
}

export async function decryptBrokerDelivery(
  db: Executor,
  raw: unknown,
): Promise<{ provider: BrokerProviderSlug; token: Record<string, unknown> }> {
  const instance = await readStoredInstance(db);
  if (!instance) throw new BrokerRegistrationError("broker_unavailable");
  const delivery = BrokerDeliverySchema.parse(raw);
  const token = await decryptBrokerEnvelope({
    private_key: decryptPrivateKey(instance.transport_private_key),
    delivery,
  });
  return { provider: delivery.provider, token };
}

export async function decryptBrokerEnvelope(input: {
  private_key: JsonWebKey;
  delivery: z.infer<typeof BrokerDeliverySchema>;
}): Promise<Record<string, unknown>> {
  const { delivery } = input;
  const privateKey = await webcrypto.subtle.importKey(
    "jwk",
    input.private_key,
    { name: "ECDH", namedCurve: "P-256" },
    false,
    ["deriveBits"],
  );
  const peer = await webcrypto.subtle.importKey(
    "jwk",
    delivery.ephemeral_public_key,
    { name: "ECDH", namedCurve: "P-256" },
    false,
    [],
  );
  const secret = await webcrypto.subtle.deriveBits({ name: "ECDH", public: peer }, privateKey, 256);
  const key = await webcrypto.subtle.importKey("raw", secret, { name: "AES-GCM" }, false, [
    "decrypt",
  ]);
  const plain = await webcrypto.subtle.decrypt(
    {
      name: "AES-GCM",
      iv: Buffer.from(delivery.iv, "base64url"),
      additionalData: Buffer.from(delivery.delivery_id),
    },
    key,
    Buffer.concat([
      Buffer.from(delivery.ciphertext, "base64url"),
      Buffer.from(delivery.auth_tag, "base64url"),
    ]),
  );
  return z.record(z.string(), z.unknown()).parse(JSON.parse(Buffer.from(plain).toString("utf8")));
}

export async function importBrokerDeliveryToConnector(input: {
  db: Db;
  raw: unknown;
  tenant_id: string;
  connector_id: string;
  environment: "dev" | "prod";
  actor_id: string | null;
}): Promise<{ credential_id: string; provider: BrokerProviderSlug }> {
  const decoded = await decryptBrokerDelivery(input.db, input.raw);
  const access_token = z.string().min(1).parse(decoded.token.access_token);
  const refresh_token =
    typeof decoded.token.refresh_token === "string" ? decoded.token.refresh_token : null;
  const expires_at =
    typeof decoded.token.expires_at === "string" ? new Date(decoded.token.expires_at) : null;
  const row = await upsertCredential(
    {
      tenant_id: input.tenant_id,
      connector_id: input.connector_id,
      environment: input.environment,
      mode: "oauth2",
      value: {
        mode: "oauth2",
        access_token,
        token_type:
          typeof decoded.token.token_type === "string" ? decoded.token.token_type : "Bearer",
      },
      oauth2_refresh_token: refresh_token,
      oauth2_expires_at: expires_at && Number.isFinite(expires_at.getTime()) ? expires_at : null,
      oauth2_granted_scopes: typeof decoded.token.scope === "string" ? decoded.token.scope : null,
      actor_id: input.actor_id,
      source: "oauth_callback",
    },
    input.db,
  );
  await markBrokerCredential(input.db, input.tenant_id, row.id, decoded.provider);
  return { credential_id: row.id, provider: decoded.provider };
}

export async function startBrokerOAuth(input: {
  db: Executor;
  provider: BrokerProviderSlug;
  fetcher?: (url: string, init: RequestInit) => Promise<Response>;
  now?: Date;
}): Promise<z.infer<typeof OAuthStartResponseSchema>> {
  const instance = await readStoredInstance(input.db);
  if (!instance) throw new BrokerRegistrationError("broker_unavailable");
  const issued_at = (input.now ?? new Date()).toISOString();
  const nonce = encoded(webcrypto.getRandomValues(new Uint8Array(24)));
  const body = JSON.stringify({
    instance_id: instance.instance_id,
    provider: input.provider,
    issued_at,
    nonce,
  });
  const signature = await sign(
    decryptPrivateKey(instance.private_key),
    `${issued_at}.${nonce}.${body}`,
  );
  let response: Response;
  try {
    response = await (input.fetcher ?? fetch)(
      `${instance.broker_url}/v1/cloud-broker/oauth/start`,
      {
        method: "POST",
        headers: {
          "content-type": "application/json",
          "x-subkit-instance-id": instance.instance_id,
          "x-subkit-instance-nonce": nonce,
          "x-subkit-instance-signature": signature,
          "x-subkit-instance-signature-alg": "ES256",
        },
        body,
        redirect: "error",
        signal: AbortSignal.timeout(10_000),
      },
    );
  } catch {
    throw new BrokerRegistrationError("broker_unavailable");
  }
  if (!response.ok) {
    await response.body?.cancel();
    throw new BrokerRegistrationError("broker_unavailable");
  }
  const parsed = OAuthStartResponseSchema.safeParse(await readJsonBody(response));
  if (!parsed.success) throw new BrokerRegistrationError("broker_response_invalid");
  return parsed.data;
}

export async function consumeBrokerDeliveryFromCloud(input: {
  db: Executor;
  provider: BrokerProviderSlug;
  delivery_id: string;
  fetcher?: (url: string, init: RequestInit) => Promise<Response>;
  now?: Date;
}): Promise<unknown> {
  const instance = await readStoredInstance(input.db);
  if (!instance) throw new BrokerRegistrationError("broker_unavailable");
  const issued_at = (input.now ?? new Date()).toISOString();
  const nonce = encoded(webcrypto.getRandomValues(new Uint8Array(24)));
  const body = JSON.stringify({
    instance_id: instance.instance_id,
    provider: input.provider,
    delivery_id: input.delivery_id,
    issued_at,
    nonce,
  });
  const signature = await sign(
    decryptPrivateKey(instance.private_key),
    `${issued_at}.${nonce}.${body}`,
  );
  let response: Response;
  try {
    response = await (input.fetcher ?? fetch)(
      `${instance.broker_url}/v1/cloud-broker/oauth/deliveries/${input.delivery_id}/consume`,
      {
        method: "POST",
        headers: {
          "content-type": "application/json",
          "x-subkit-instance-id": instance.instance_id,
          "x-subkit-instance-nonce": nonce,
          "x-subkit-instance-signature": signature,
          "x-subkit-instance-signature-alg": "ES256",
        },
        body,
        redirect: "error",
        signal: AbortSignal.timeout(10_000),
      },
    );
  } catch {
    throw new BrokerRegistrationError("broker_unavailable");
  }
  if (!response.ok) {
    await response.body?.cancel();
    throw new BrokerRegistrationError("broker_unavailable");
  }
  return await response.json();
}

export async function readBrokerDeliveryStatus(input: {
  db: Executor;
  provider: BrokerProviderSlug;
  delivery_id: string;
  fetcher?: (url: string, init: RequestInit) => Promise<Response>;
  now?: Date;
}): Promise<z.infer<typeof BrokerDeliveryStatusSchema>> {
  const instance = await readStoredInstance(input.db);
  if (!instance) throw new BrokerRegistrationError("broker_unavailable");
  const issued_at = (input.now ?? new Date()).toISOString();
  const nonce = encoded(webcrypto.getRandomValues(new Uint8Array(24)));
  const body = JSON.stringify({
    instance_id: instance.instance_id,
    provider: input.provider,
    delivery_id: input.delivery_id,
    issued_at,
    nonce,
  });
  const signature = await sign(
    decryptPrivateKey(instance.private_key),
    `${issued_at}.${nonce}.${body}`,
  );
  let response: Response;
  try {
    response = await (input.fetcher ?? fetch)(
      `${instance.broker_url}/v1/cloud-broker/oauth/deliveries/${input.delivery_id}/status`,
      {
        method: "POST",
        headers: {
          "content-type": "application/json",
          "x-subkit-instance-id": instance.instance_id,
          "x-subkit-instance-nonce": nonce,
          "x-subkit-instance-signature": signature,
          "x-subkit-instance-signature-alg": "ES256",
        },
        body,
        redirect: "error",
        signal: AbortSignal.timeout(10_000),
      },
    );
  } catch {
    throw new BrokerRegistrationError("broker_unavailable");
  }
  if (!response.ok) {
    await response.body?.cancel();
    throw new BrokerRegistrationError("broker_unavailable");
  }
  const parsed = BrokerDeliveryStatusSchema.safeParse(await readJsonBody(response));
  if (!parsed.success) throw new BrokerRegistrationError("broker_response_invalid");
  return parsed.data;
}

export async function refreshBrokerOAuth(input: {
  db: Executor;
  provider: BrokerProviderSlug;
  refresh_token: string;
  fetcher?: (url: string, init: RequestInit) => Promise<Response>;
  now?: Date;
}): Promise<Record<string, unknown>> {
  const instance = await readStoredInstance(input.db);
  if (!instance) throw new BrokerRegistrationError("broker_unavailable");
  const issued_at = (input.now ?? new Date()).toISOString();
  const nonce = encoded(webcrypto.getRandomValues(new Uint8Array(24)));
  const body = JSON.stringify({
    instance_id: instance.instance_id,
    provider: input.provider,
    refresh_token: input.refresh_token,
    issued_at,
    nonce,
  });
  const signature = await sign(
    decryptPrivateKey(instance.private_key),
    `${issued_at}.${nonce}.${body}`,
  );
  let response: Response;
  try {
    response = await (input.fetcher ?? fetch)(
      `${instance.broker_url}/v1/cloud-broker/oauth/refresh`,
      {
        method: "POST",
        headers: {
          "content-type": "application/json",
          "x-subkit-instance-id": instance.instance_id,
          "x-subkit-instance-nonce": nonce,
          "x-subkit-instance-signature": signature,
          "x-subkit-instance-signature-alg": "ES256",
        },
        body,
        redirect: "error",
        signal: AbortSignal.timeout(10_000),
      },
    );
  } catch {
    throw new BrokerRegistrationError("broker_unavailable");
  }
  if (!response.ok) {
    await response.body?.cancel();
    throw new BrokerRegistrationError("broker_unavailable");
  }
  const raw = await readJsonBody(response);
  const decoded = await decryptBrokerDelivery(input.db, raw);
  if (decoded.provider !== input.provider)
    throw new BrokerRegistrationError("broker_response_invalid");
  return decoded.token;
}
