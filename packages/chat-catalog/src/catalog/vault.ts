import { z } from "zod";

export const VAULT_VIEW_KINDS = [
  "card",
  "bank_account",
  "api_key",
  "login",
  "oauth",
  "certificate",
  "identity",
  "address",
  "note",
] as const;
export const VaultViewKindSchema = z.enum(VAULT_VIEW_KINDS);
export type VaultViewKind = z.infer<typeof VaultViewKindSchema>;

export const VAULT_KIND_FROM_ENGINE = {
  secret: "api_key",
  login: "login",
  card: "card",
  bank_account: "bank_account",
  note: "note",
  connector: "oauth",
  template_client: "oauth",
  identity: "identity",
  address: "address",
} as const satisfies Record<string, VaultViewKind>;

export const VaultMetadataSchema = z
  .strictObject({
    username_hint: z.string().max(120),
    has_totp: z.boolean(),
    brand: z.string().max(40),
    last4: z.string().regex(/^\d{4}$/),
    exp_month: z.number().int().min(1).max(12),
    exp_year: z.number().int().min(2000).max(2200),
    iban_last4: z.string().regex(/^[0-9A-Z]{4}$/),
    country: z.string().regex(/^[A-Z]{2}$/),
    city: z.string().max(80),
    label_hint: z.string().max(120),
    provider: z.string().max(60),
    scopes: z.array(z.string().max(120)).max(40),
    subject: z.string().max(200),
    issuer: z.string().max(200),
    not_after: z.iso.date(),
  })
  .partial()
  .meta({ description: "Public metadata only. Never a password, number, token or key." });
export type VaultMetadata = z.infer<typeof VaultMetadataSchema>;

export const VaultItemViewSchema = z
  .strictObject({
    id: z.string().min(1).max(64),
    name: z.string().min(1).max(80),
    kind: VaultViewKindSchema,
    description: z.string().max(200).optional(),
    metadata: VaultMetadataSchema,
    lastUsedAt: z.iso.datetime({ offset: true }).optional(),
  })
  .meta({ description: "A vault entry, always masked. Values are revealed only by the host." });
export type VaultItemView = z.infer<typeof VaultItemViewSchema>;

export const REVEAL_SECONDS = 30;

export function maskedIban(country: string | undefined, last4: string | undefined): string {
  return `${country ?? "••"}•• •••• •••• •••• •• ${last4 ?? "••••"}`.replace(/\s+/g, " ");
}

export function maskedCard(last4: string | undefined): string {
  return `•••• •••• •••• ${last4 ?? "••••"}`;
}

export function expiryOf(metadata: VaultMetadata): string | null {
  if (metadata.exp_month === undefined || metadata.exp_year === undefined) return null;
  return `${String(metadata.exp_month).padStart(2, "0")}/${String(metadata.exp_year % 100).padStart(2, "0")}`;
}

export function expiresWithin(notAfter: string | undefined, today: string, days: number): boolean {
  if (!notAfter) return false;
  const left = (Date.parse(notAfter) - Date.parse(today)) / 86_400_000;
  return left <= days;
}

export type VaultFieldKey =
  | "number"
  | "expiry"
  | "holder"
  | "iban"
  | "bic"
  | "username"
  | "password"
  | "provider"
  | "token"
  | "subject"
  | "issuer"
  | "validUntil"
  | "privateKey"
  | "initials"
  | "fullName"
  | "birthDate"
  | "documentNumber"
  | "place"
  | "street"
  | "postalCode"
  | "text";

export interface VaultField {
  readonly key: VaultFieldKey;
  readonly display: string;
  readonly secret: boolean;
}

export const VAULT_DOTS = "••••••••••••";
const secret = (key: VaultFieldKey, display = VAULT_DOTS): VaultField => ({
  key,
  display,
  secret: true,
});
const plain = (key: VaultFieldKey, display: string | undefined): VaultField[] =>
  display ? [{ key, display, secret: false }] : [];

function assertNever(value: never): never {
  throw new Error(`unknown vault kind ${JSON.stringify(value)}`);
}

export function vaultFields(item: VaultItemView): VaultField[] {
  const m = item.metadata;
  switch (item.kind) {
    case "card":
      return [
        secret("number", maskedCard(m.last4)),
        ...plain("expiry", expiryOf(m) ?? undefined),
        secret("holder"),
      ];
    case "bank_account":
      return [secret("iban", maskedIban(m.country, m.iban_last4)), secret("bic"), secret("holder")];
    case "api_key":
      return [...plain("provider", m.provider), secret("token")];
    case "login":
      return [...plain("username", m.username_hint), secret("password")];
    case "oauth":
      return [
        ...plain("provider", m.provider),
        ...plain("username", m.username_hint),
        secret("token"),
      ];
    case "certificate":
      return [
        ...plain("subject", m.subject),
        ...plain("issuer", m.issuer),
        ...plain("validUntil", m.not_after),
        secret("privateKey"),
      ];
    case "identity":
      return [
        ...plain("initials", m.label_hint),
        secret("fullName"),
        secret("birthDate"),
        secret("documentNumber"),
      ];
    case "address":
      return [
        ...plain("place", [m.city, m.country].filter(Boolean).join(", ") || undefined),
        secret("street"),
        secret("postalCode"),
      ];
    case "note":
      return [secret("text")];
    default:
      return assertNever(item.kind);
  }
}

export function vaultSummary(item: VaultItemView): string | null {
  const shown = vaultFields(item).find((field) => field.display !== VAULT_DOTS);
  return shown ? shown.display : null;
}

const REVEAL_ALIAS: Readonly<Record<string, VaultFieldKey>> = { line1: "street" };

export function revealKey(engineKey: string): string {
  return (
    REVEAL_ALIAS[engineKey] ??
    engineKey.replace(/_([a-z0-9])/g, (_match, letter: string) => letter.toUpperCase())
  );
}
