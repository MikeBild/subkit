import { describe, expect, test } from "bun:test";
import { de } from "@ui/i18n/de";
import { deriveCollection, initialCollectionState } from "@ui/lib/collection";
import type { OverviewItem } from "@/api/vault";
import type { VaultItem } from "./vault";
import { managedView, storedView, vaultCollectionConfig, vaultEntries } from "./view";

function item(overrides: Partial<VaultItem> = {}): VaultItem {
  return {
    id: "00000000-0000-4000-8000-000000000001",
    name: "crm-token",
    kind: "secret",
    scope: "workspace",
    environment: "prod",
    description: null,
    version: 1,
    connector: null,
    template_slug: null,
    fields: ["token"],
    metadata: {},
    origins: [],
    created_at: "2026-11-01T08:00:00.000Z",
    updated_at: "2026-11-01T08:00:00.000Z",
    rotated_at: null,
    last_used_at: null,
    ...overrides,
  };
}

const overview: OverviewItem = {
  id: "anthropic",
  name: "Anthropic",
  source: "ai_connection",
  kind: "anthropic",
  scope: "workspace",
  environment: null,
  owner_user_id: null,
  last_used_at: "2026-12-05T08:00:00.000Z",
  expires_at: null,
  auto_renew: null,
  last_refreshed_at: null,
  refresh_failed_at: null,
  manage_path: "/v1/ai/connections/anthropic",
};

describe("vault view", () => {
  test("every engine kind becomes a masked catalog view with its public hints", () => {
    expect(
      storedView(
        item({
          kind: "card",
          metadata: { brand: "visa", last4: "4242", exp_month: 8, exp_year: 2028 },
        }),
      ),
    ).toMatchObject({ kind: "card", metadata: { brand: "visa", last4: "4242" } });
    expect(
      storedView(item({ kind: "address", metadata: { city: "Berlin", country: "DE" } })).kind,
    ).toBe("address");
    expect(storedView(item({ kind: "identity", metadata: { label_hint: "A. L." } })).kind).toBe(
      "identity",
    );
    expect(
      storedView(
        item({ kind: "connector", connector: { id: "c", slug: "gmail", display_name: "Gmail" } }),
      ),
    ).toMatchObject({ kind: "oauth", metadata: { provider: "Gmail" } });
    expect(storedView(item({ last_used_at: "2026-12-01T08:00:00.000Z" })).lastUsedAt).toBe(
      "2026-12-01T08:00:00.000Z",
    );
  });

  test("metadata that does not fit the view is dropped instead of hiding the entry", () => {
    const view = storedView(item({ kind: "card", metadata: { last4: "4242424242" } }));
    expect(view).toEqual({
      id: "00000000-0000-4000-8000-000000000001",
      name: "crm-token",
      kind: "card",
      metadata: {},
    });
  });

  test("managed entries keep their source as description", () => {
    expect(managedView(overview, "Anthropic", "AI connection")).toMatchObject({
      kind: "api_key",
      description: "AI connection",
      lastUsedAt: "2026-12-05T08:00:00.000Z",
    });
  });

  test("type chips count each kind and grouping follows the kind order", () => {
    const entries = vaultEntries(
      [item(), item({ id: "2", name: "home", kind: "address", metadata: { city: "Berlin" } })],
      [overview],
      (entry) => ({ name: entry.name, description: "AI connection" }),
    );
    const config = vaultCollectionConfig((key) => key, de.catalog.vault.kind);
    const result = deriveCollection(entries, config, initialCollectionState(config));
    const count = (id: string) => result.chips.find((chip) => chip.id === id)?.count;
    expect(count("all")).toBe(3);
    expect(count("api_key")).toBe(2);
    expect(count("address")).toBe(1);
    expect(result.groups.map((group) => group.label)).toEqual(["API-Key", "Adresse"]);
    const found = deriveCollection(entries, config, {
      ...initialCollectionState(config),
      q: "berlin",
    });
    expect(found.shown.map((entry) => entry.view.name)).toEqual(["home"]);
  });
});
