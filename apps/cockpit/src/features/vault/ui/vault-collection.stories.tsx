import type { Meta, StoryObj } from "@storybook/react-vite";
import { de } from "@ui/i18n/de";
import { expect, fn, userEvent, waitFor, within } from "storybook/test";
import type { OverviewItem } from "@/api/vault";
import { withI18n } from "@/lib/story-i18n";
import type { VaultItem } from "../model/vault";
import { vaultEntries } from "../model/view";
import { VaultCollection } from "./vault-collection";

const v = de.catalog.vault;

const stored = (patch: Partial<VaultItem>): VaultItem => ({
  id: "00000000-0000-4000-8000-000000000001",
  name: "crm-token",
  kind: "secret",
  scope: "person",
  environment: "prod",
  description: null,
  version: 1,
  connector: null,
  template_slug: null,
  fields: [],
  metadata: {},
  origins: [],
  created_at: "2026-11-01T08:00:00.000Z",
  updated_at: "2026-11-01T08:00:00.000Z",
  rotated_at: null,
  last_used_at: "2026-12-04T09:00:00.000Z",
  ...patch,
});

const STORED: VaultItem[] = [
  stored({}),
  stored({
    id: "00000000-0000-4000-8000-000000000002",
    name: "firmenkarte",
    kind: "card",
    metadata: { brand: "visa", last4: "4242", exp_month: 8, exp_year: 2028 },
  }),
  stored({
    id: "00000000-0000-4000-8000-000000000003",
    name: "geschaeftskonto",
    kind: "bank_account",
    metadata: { iban_last4: "3000", country: "DE" },
    last_used_at: null,
  }),
  stored({
    id: "00000000-0000-4000-8000-000000000004",
    name: "jira",
    kind: "login",
    metadata: { username_hint: "bo…", has_totp: true },
  }),
  stored({
    id: "00000000-0000-4000-8000-000000000005",
    name: "adresse",
    kind: "address",
    metadata: { city: "Berlin", country: "DE" },
  }),
  stored({
    id: "00000000-0000-4000-8000-000000000006",
    name: "ausweis",
    kind: "identity",
    metadata: { label_hint: "K. L." },
  }),
  stored({ id: "00000000-0000-4000-8000-000000000007", name: "recovery", kind: "note" }),
];

const MANAGED: OverviewItem[] = [
  {
    id: "anthropic",
    name: "Anthropic",
    source: "ai_connection",
    kind: "anthropic",
    scope: "person",
    environment: null,
    owner_user_id: null,
    last_used_at: "2026-12-05T08:00:00.000Z",
    expires_at: null,
    auto_renew: null,
    last_refreshed_at: null,
    refresh_failed_at: null,
    manage_path: "/v1/ai/connections/anthropic",
  },
];

const ENTRIES = vaultEntries(STORED, MANAGED, (item) => ({
  name: item.name,
  description: "KI-Verbindung",
}));

const meta = {
  title: "Features/Vault/VaultCollection",
  component: VaultCollection,
  tags: ["visual"],
  decorators: [withI18n],
  args: {
    entries: ENTRIES,
    permissions: ["vault:read", "vault:reveal"],
    onOpen: fn(),
    reveal: fn(async () => ({ ok: true as const, values: { token: "sk-live-demo" } })),
  },
} satisfies Meta<typeof VaultCollection>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Rows: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByRole("heading", { name: /Kreditkarte/ })).toBeVisible();
    await expect(canvas.getByRole("heading", { name: /API-Key/ })).toBeVisible();
    await expect(canvasElement.textContent).toContain("•••• •••• •••• 4242");
    await expect(canvasElement.textContent).toContain("Berlin, DE");
  },
};

export const TypeChip: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const chips = canvas.getByRole("group", { name: "Filter" });
    await userEvent.click(within(chips).getByRole("button", { name: /Adresse/ }));
    await waitFor(() => expect(canvas.queryByText("crm-token")).toBeNull());
    await expect(canvas.getByText("adresse")).toBeVisible();
  },
};

export const Search: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.type(canvas.getByRole("searchbox"), "jira");
    await waitFor(() => expect(canvas.queryByText("firmenkarte")).toBeNull());
    await expect(canvas.getByText("jira")).toBeVisible();
  },
};

export const Cards: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.click(canvas.getByText("Kacheln"));
    await waitFor(() =>
      expect(canvasElement.querySelector('[data-variant="card"]')).not.toBeNull(),
    );
  },
};

export const RevealAndOpen: Story = {
  play: async ({ args, canvasElement }) => {
    const canvas = within(canvasElement);
    const row = canvas.getByRole("article", { name: /crm-token/ });
    await userEvent.click(within(row).getByRole("button", { name: v.reveal }));
    await waitFor(() => expect(row.textContent).toContain("sk-live-demo"));
    await userEvent.click(within(row).getByRole("button", { name: "crm-token" }));
    await expect(args.onOpen).toHaveBeenCalled();
    const managed = canvas.getByRole("article", { name: /Anthropic/ });
    await expect(within(managed).queryByRole("button", { name: v.reveal })).toBeNull();
  },
};
