import { createHash, randomUUID, webcrypto } from "node:crypto";
import { brokerProviderSlugs } from "@shared/broker-providers.ts";
import { z } from "zod";

export { brokerProviderSlugs };

export const BrokerPublicKey = z.object({
  kty: z.literal("EC"),
  crv: z.literal("P-256"),
  x: z.string(),
  y: z.string(),
});
export const BrokerRegistration = z.object({
  public_key: BrokerPublicKey,
  transport_public_key: BrokerPublicKey,
  issued_at: z.string().datetime(),
  nonce: z.string().min(16),
});
export const BrokerStart = z.object({
  instance_id: z.string().uuid(),
  provider: z.enum(brokerProviderSlugs),
  delivery_id: z.string().uuid().optional(),
  issued_at: z.string().datetime(),
  nonce: z.string().min(16),
});
export const BrokerRevocation = z.object({
  instance_id: z.string().uuid(),
  issued_at: z.string().datetime(),
  nonce: z.string().min(16),
});

export function brokerReplayKey(instance_id: string, nonce: string): string {
  return createHash("sha256").update(`${instance_id}.${nonce}`).digest("hex");
}

export async function verifyBrokerSignature(input: {
  public_key: z.infer<typeof BrokerPublicKey>;
  issued_at: string;
  nonce: string;
  body: string;
  signature: string;
}): Promise<boolean> {
  const key = await webcrypto.subtle.importKey(
    "jwk",
    input.public_key,
    { name: "ECDSA", namedCurve: "P-256" },
    false,
    ["verify"],
  );
  return webcrypto.subtle.verify(
    { name: "ECDSA", hash: "SHA-256" },
    key,
    Buffer.from(input.signature, "base64url"),
    Buffer.from(`${input.issued_at}.${input.nonce}.${input.body}`),
  );
}

export function brokerDelivery(input: {
  provider: z.infer<typeof BrokerStart>["provider"];
  envelope: unknown;
  now?: Date;
}) {
  const now = input.now ?? new Date();
  return {
    id: randomUUID(),
    provider: input.provider,
    envelope: input.envelope,
    expires_at: new Date(now.getTime() + 5 * 60_000),
  };
}

export async function encryptBrokerDelivery(input: {
  delivery_id: string;
  provider: z.infer<typeof BrokerStart>["provider"];
  transport_public_key: z.infer<typeof BrokerPublicKey>;
  token: Record<string, unknown>;
}): Promise<{
  provider: z.infer<typeof BrokerStart>["provider"];
  ephemeral_public_key: z.infer<typeof BrokerPublicKey>;
  ciphertext: string;
  iv: string;
  auth_tag: string;
}> {
  const recipient = await webcrypto.subtle.importKey(
    "jwk",
    input.transport_public_key,
    { name: "ECDH", namedCurve: "P-256" },
    false,
    [],
  );
  const ephemeral = await webcrypto.subtle.generateKey(
    { name: "ECDH", namedCurve: "P-256" },
    true,
    ["deriveBits"],
  );
  const secret = await webcrypto.subtle.deriveBits(
    { name: "ECDH", public: recipient },
    ephemeral.privateKey,
    256,
  );
  const key = await webcrypto.subtle.importKey("raw", secret, { name: "AES-GCM" }, false, [
    "encrypt",
  ]);
  const iv = webcrypto.getRandomValues(new Uint8Array(12));
  const sealed = new Uint8Array(
    await webcrypto.subtle.encrypt(
      { name: "AES-GCM", iv, additionalData: Buffer.from(input.delivery_id) },
      key,
      Buffer.from(JSON.stringify(input.token)),
    ),
  );
  const tag = sealed.slice(-16);
  const ciphertext = sealed.slice(0, -16);
  return {
    provider: input.provider,
    ephemeral_public_key: BrokerPublicKey.parse(
      await webcrypto.subtle.exportKey("jwk", ephemeral.publicKey),
    ),
    ciphertext: Buffer.from(ciphertext).toString("base64url"),
    iv: Buffer.from(iv).toString("base64url"),
    auth_tag: Buffer.from(tag).toString("base64url"),
  };
}
