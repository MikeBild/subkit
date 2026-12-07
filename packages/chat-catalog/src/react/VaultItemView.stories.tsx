import type { Meta, StoryObj } from "@storybook/react-vite";
import { de } from "@ui/i18n/de";
import { expect, fn, userEvent, waitFor, within } from "storybook/test";
import { VAULT_REVEALED, VAULT_SAMPLES } from "../cards/result-samples.ts";
import { SUBKIT_CATALOG_ID } from "../catalog/subkit.ts";
import type { VaultViewKind } from "../catalog/vault.ts";
import { SurfacePlayer } from "./SurfacePlayer.tsx";
import { VaultItemCard, type VaultReveal, VaultRevealProvider } from "./VaultItemView.tsx";

const v = de.catalog.vault;

const meta = {
  title: "Catalog/VaultItemView",
  component: VaultItemCard,
  tags: ["visual"],
  args: { item: VAULT_SAMPLES.card },
  decorators: [
    (Story) => (
      <div className="max-w-md">
        <Story />
      </div>
    ),
  ],
} satisfies Meta<typeof VaultItemCard>;

export default meta;
type Story = StoryObj<typeof meta>;

const revealing = (kind: VaultViewKind): VaultReveal =>
  fn(async () => ({ ok: true as const, values: VAULT_REVEALED[kind] }));

const masked = (kind: VaultViewKind, visible: string, hidden: string): Story => ({
  args: { item: VAULT_SAMPLES[kind], reveal: revealing(kind) },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByText(visible)).toBeVisible();
    await expect(canvasElement.textContent).not.toContain(hidden);
    await expect(canvas.getByRole("button", { name: v.reveal })).toBeEnabled();
  },
});

const revealed = (kind: VaultViewKind, hidden: string): Story => ({
  args: { item: VAULT_SAMPLES[kind], reveal: revealing(kind) },
  play: async ({ args, canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.click(canvas.getByRole("button", { name: v.reveal }));
    await expect(args.reveal).toHaveBeenCalledWith(VAULT_SAMPLES[kind].id);
    await waitFor(() => expect(canvasElement.textContent).toContain(hidden));
    await expect(canvas.getByText(v.hidesIn(30), { selector: "span:not(.sr-only)" })).toBeVisible();
    await userEvent.click(canvas.getByRole("button", { name: v.hide }));
    await expect(canvasElement.textContent).not.toContain(hidden);
  },
});

export const CardMasked = masked("card", "•••• •••• •••• 4242", "4242 4242 4242 4242");
export const CardRevealed = revealed("card", "4242 4242 4242 4242");
export const BankAccountMasked = masked(
  "bank_account",
  "DE•• •••• •••• •••• •• 3000",
  "COBADEFFXXX",
);
export const BankAccountRevealed = revealed("bank_account", "DE89 3704 0044 0532 0130 00");
export const ApiKeyMasked = masked("api_key", "Anthropic", "sk-ant-demo");
export const ApiKeyRevealed = revealed("api_key", "sk-ant-demo-0000000000000000");
export const LoginMasked = masked("login", "bot@acme.example", "correct-horse-battery");
export const LoginRevealed = revealed("login", "correct-horse-battery");
export const OAuthMasked: Story = {
  ...masked("oauth", "Google", "oauth-example-access-token"),
  play: async (context) => {
    await masked("oauth", "Google", "oauth-example-access-token").play?.(context);
    const scopes = within(context.canvasElement).getByRole("list", { name: v.field.scopes });
    await expect(within(scopes).getAllByRole("listitem")).toHaveLength(3);
  },
};
export const OAuthRevealed = revealed("oauth", "oauth-example-access-token");
export const CertificateMasked: Story = {
  ...masked("certificate", "CN=subkit-client,O=Acme GmbH", "BEGIN PRIVATE KEY"),
  play: async (context) => {
    await masked("certificate", "CN=Acme Root CA", "BEGIN PRIVATE KEY").play?.(context);
    await expect(within(context.canvasElement).getByText(v.expiresSoon)).toBeVisible();
  },
};
export const CertificateRevealed = revealed("certificate", "BEGIN PRIVATE KEY");
export const IdentityMasked = masked("identity", "K. L.", "C01X00T47");
export const IdentityRevealed = revealed("identity", "C01X00T47");
export const AddressMasked = masked("address", "Berlin, DE", "Main Street 1");
export const AddressRevealed = revealed("address", "Main Street 1");
export const NoteMasked = masked("note", `${v.kind.note} · GitHub`, "abcd-efgh");
export const NoteRevealed = revealed("note", "abcd-efgh");

export const Row: Story = {
  args: { item: VAULT_SAMPLES.card, reveal: revealing("card"), variant: "row", onOpen: fn() },
  play: async ({ args, canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByText(`${v.kind.card} · •••• •••• •••• 4242`)).toBeVisible();
    await expect(canvasElement.querySelector("dl")).toBeNull();
    await userEvent.click(canvas.getByRole("button", { name: "company-visa" }));
    await expect(args.onOpen).toHaveBeenCalled();
    await userEvent.click(canvas.getByRole("button", { name: v.reveal }));
    await waitFor(() => expect(canvasElement.textContent).toContain("4242 4242 4242 4242"));
    await userEvent.keyboard("{Tab}");
  },
};

export const NeedsFreshSignIn: Story = {
  args: {
    item: VAULT_SAMPLES.card,
    reveal: fn(async () => ({ ok: false as const, error: "reauth" as const })),
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.click(canvas.getByRole("button", { name: v.reveal }));
    await expect(await canvas.findByRole("alert")).toHaveTextContent(v.reauth);
    await expect(canvasElement.textContent).not.toContain("4242 4242 4242 4242");
  },
};

export const WithoutRevealPermission: Story = {
  args: { item: VAULT_SAMPLES.login, reveal: null },
  play: async ({ canvasElement }) => {
    await expect(within(canvasElement).queryByRole("button", { name: v.reveal })).toBeNull();
  },
};

const SURFACE = "vault-demo";

export const InA2uiSurface: StoryObj<typeof SurfacePlayer> = {
  render: (args) => (
    <VaultRevealProvider value={revealing("api_key")}>
      <SurfacePlayer {...args} />
    </VaultRevealProvider>
  ),
  args: {
    surfaceId: SURFACE,
    onAction: fn(),
    messages: [
      {
        version: "1.0",
        createSurface: {
          surfaceId: SURFACE,
          catalogId: SUBKIT_CATALOG_ID,
          components: [{ id: "root", component: "VaultItemView", item: { "@path": "/item" } }],
          dataModel: { item: VAULT_SAMPLES.api_key },
        },
      },
    ],
  },
  play: async ({ args, canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.click(canvas.getByRole("button", { name: v.reveal }));
    await expect(await canvas.findByText("sk-ant-demo-0000000000000000")).toBeVisible();
    await expect(args.onAction).not.toHaveBeenCalled();
  },
};
