import { describe, expect, test } from "bun:test";
import { VAULT_SAMPLES } from "../cards/result-samples.ts";
import {
  expiresWithin,
  expiryOf,
  maskedCard,
  maskedIban,
  revealKey,
  VAULT_DOTS,
  VAULT_KIND_FROM_ENGINE,
  VAULT_VIEW_KINDS,
  VaultItemViewSchema,
  vaultFields,
  vaultSummary,
} from "./vault.ts";

describe("VaultItemViewSchema", () => {
  test("every sample kind parses", () => {
    expect(Object.keys(VAULT_SAMPLES).sort()).toEqual([...VAULT_VIEW_KINDS].sort());
    for (const item of Object.values(VAULT_SAMPLES))
      expect(VaultItemViewSchema.safeParse(item).success).toBe(true);
  });

  test("secret values never fit into the schema", () => {
    const base = VAULT_SAMPLES.card;
    for (const leak of [
      { ...base, value: "4242 4242 4242 4242" },
      { ...base, password: "x" },
      { ...base, metadata: { ...base.metadata, number: "4242424242424242" } },
      { ...base, metadata: { ...base.metadata, password: "x" } },
      { ...base, metadata: { ...base.metadata, token: "sk-1" } },
      { ...base, metadata: { ...base.metadata, last4: "42424242" } },
      { ...base, metadata: { ...base.metadata, iban_last4: "DE89370400440532013000" } },
    ])
      expect(VaultItemViewSchema.safeParse(leak).success).toBe(false);
  });

  test("every engine kind maps to a view", () => {
    expect(VAULT_KIND_FROM_ENGINE.secret).toBe("api_key");
    expect(VAULT_KIND_FROM_ENGINE.connector).toBe("oauth");
    expect(VAULT_KIND_FROM_ENGINE.identity).toBe("identity");
    expect(VAULT_KIND_FROM_ENGINE.address).toBe("address");
    for (const kind of Object.values(VAULT_KIND_FROM_ENGINE))
      expect(VAULT_VIEW_KINDS).toContain(kind);
  });

  test("address metadata from the engine parses", () => {
    expect(
      VaultItemViewSchema.safeParse({
        id: "a",
        name: "home",
        kind: "address",
        metadata: { city: "Berlin", country: "DE" },
      }).success,
    ).toBe(true);
  });
});

describe("masking helpers", () => {
  test("cards and IBANs keep only the last four", () => {
    expect(maskedCard("4242")).toBe("•••• •••• •••• 4242");
    expect(maskedIban("DE", "3000")).toBe("DE•• •••• •••• •••• •• 3000");
    expect(maskedIban(undefined, undefined)).toContain("••••");
  });

  test("expiry", () => {
    expect(expiryOf({ exp_month: 8, exp_year: 2028 })).toBe("08/28");
    expect(expiryOf({ exp_month: 8 })).toBeNull();
    expect(expiresWithin("2026-12-20", "2026-12-05", 30)).toBe(true);
    expect(expiresWithin("2027-06-20", "2026-12-05", 30)).toBe(false);
    expect(expiresWithin(undefined, "2026-12-05", 30)).toBe(false);
  });
});

describe("fields per kind", () => {
  test("every kind keeps its secrets masked and shows only public hints", () => {
    for (const item of Object.values(VAULT_SAMPLES)) {
      const fields = vaultFields(item);
      expect(fields.some((field) => field.secret)).toBe(true);
      for (const field of fields.filter((entry) => entry.secret))
        expect(field.display.replace(/[^•\s]/g, "").length).toBeGreaterThan(0);
    }
    expect(vaultFields(VAULT_SAMPLES.address).map((field) => field.key)).toEqual([
      "place",
      "street",
      "postalCode",
    ]);
    expect(vaultFields(VAULT_SAMPLES.identity)[0]).toEqual({
      key: "initials",
      display: "K. L.",
      secret: false,
    });
  });

  test("the row summary is the first public or masked hint", () => {
    expect(vaultSummary(VAULT_SAMPLES.card)).toBe("•••• •••• •••• 4242");
    expect(vaultSummary(VAULT_SAMPLES.address)).toBe("Berlin, DE");
    expect(vaultSummary(VAULT_SAMPLES.note)).toBeNull();
    expect(VAULT_DOTS).toMatch(/^•+$/);
  });

  test("engine reveal keys map to field keys", () => {
    expect(revealKey("full_name")).toBe("fullName");
    expect(revealKey("postal_code")).toBe("postalCode");
    expect(revealKey("line1")).toBe("street");
    expect(revealKey("token")).toBe("token");
  });
});
