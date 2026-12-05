import { createHash } from "node:crypto";

const GENERIC_CAPABILITY_TOKENS: ReadonlySet<string> = new Set([
  "tool",
  "tools",
  "surface",
  "capability",
  "unsupported",
  "supported",
  "support",
  "missing",
  "callable",
  "available",
  "unavailable",
  "not",
  "no",
  "cannot",
]);

const STEM_SUFFIXES = ["ation", "ition", "ing", "ion", "al", "ed", "er", "e"] as const;
const MIN_STEM_LENGTH = 3;

function stemToken(token: string): string {
  const singular =
    token.length > MIN_STEM_LENGTH && token.endsWith("s") && !token.endsWith("ss")
      ? token.slice(0, -1)
      : token;
  for (const suffix of STEM_SUFFIXES) {
    if (singular.endsWith(suffix) && singular.length - suffix.length >= MIN_STEM_LENGTH) {
      return singular.slice(0, -suffix.length);
    }
  }
  return singular;
}

export function normalizeGapIntent(text: string): string {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim()
    .replace(/\s+/g, " ");
}

export function canonicalCapabilityKey(missingCapability: string): string {
  const raw = missingCapability.trim().toLowerCase();
  const tokens = raw
    .split(/[^\p{L}\p{N}]+/u)
    .filter((token) => token.length > 0 && !GENERIC_CAPABILITY_TOKENS.has(token))
    .map(stemToken);
  const unique = [...new Set(tokens)].sort();
  return unique.length > 0 ? unique.join(" ") : raw;
}

export interface GapKeys {
  dedup_key: string;
  fingerprint: string;
  legacy_fingerprint: string;
}

function fingerprintOf(tenantId: string, key: string): string {
  return createHash("sha256").update(`${tenantId}:${key}`).digest("hex").slice(0, 32);
}

export function capabilityGapKeys(
  tenantId: string,
  missingCapability: string | null,
  requested: string,
): GapKeys | null {
  const trimmedCapability = missingCapability?.trim() ?? "";
  if (trimmedCapability.length === 0) {
    const intent = normalizeGapIntent(requested);
    if (intent.length === 0) return null;
    const fingerprint = fingerprintOf(tenantId, intent);
    return { dedup_key: intent, fingerprint, legacy_fingerprint: fingerprint };
  }
  const canonical = canonicalCapabilityKey(trimmedCapability);
  return {
    dedup_key: trimmedCapability.toLowerCase(),
    fingerprint: fingerprintOf(tenantId, `capability:${canonical}`),
    legacy_fingerprint: fingerprintOf(tenantId, trimmedCapability.toLowerCase()),
  };
}
