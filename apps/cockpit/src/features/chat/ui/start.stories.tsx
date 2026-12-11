import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, fn, within } from "storybook/test";
import type { Bootstrap } from "@/api/client";
import { SessionContext } from "@/app/session-context";
import { StoryHarness, type StorySeed } from "@/app/story-harness";
import { ChatStart } from "./start";

const SESSION: Bootstrap = {
  principal: {
    id: "22222222-2222-4222-8222-222222222222",
    kind: "user",
    email: "mira@example.com",
    display_name: "Mira",
    role_name: "owner",
    is_owner: true,
    provider: "browser_session",
  },
  tenant: {
    id: "11111111-1111-4111-8111-111111111111",
    slug: "acme",
    display_name: "Acme",
    timezone: "Europe/Berlin",
    language: "de",
    origin: "self_hosted",
    engine_operator: false,
  },
  session: { expires_at: "2026-12-23T10:00:00.000Z", absolute_expires_at: null },
  start_steps: {
    hidden: true,
    connector: true,
    workflow: true,
    run: true,
    people: true,
    client: true,
  },
  ai_access: { configured: false, provider: null, model: null, own_key: false },
  identity_memberships: false,
  local_sign_in: true,
  permissions: ["conversation:write", "workflow:read"],
  csrf_token: "csrf",
  version: "14.10.5",
  oauth_callback_url: null,
  recent_conversations: [],
};

const NO_WORKFLOWS: StorySeed = [
  [["chat", "starter-catalog"], { items: [], total: 0, categories: [], next_cursor: null }],
];

const meta = {
  title: "Features/Chat/Start",
  component: ChatStart,
  args: { onPick: fn() },
  parameters: { session: SESSION },
  render: (args, context) => (
    <SessionContext.Provider value={context.parameters.session as Bootstrap}>
      <StoryHarness locale={context.globals.locale === "en" ? "en" : "de"} seed={NO_WORKFLOWS}>
        {() => <ChatStart {...args} />}
      </StoryHarness>
    </SessionContext.Provider>
  ),
} satisfies Meta<typeof ChatStart>;

export default meta;
type Story = StoryObj<typeof meta>;

export const OffersSampleDataOnFirstRun: Story = {
  play: async ({ canvasElement, globals }) => {
    const name =
      globals.locale === "en" ? "Try it with sample data" : "Mit Beispieldaten ausprobieren";
    const entry = await within(canvasElement).findByRole("button", { name });
    await expect(entry).toHaveAttribute("data-testid", "setup-sample");
  },
};

export const StaysCalmOnceAiIsConnected: Story = {
  parameters: {
    session: {
      ...SESSION,
      ai_access: { configured: true, provider: "anthropic", model: null, own_key: true },
    },
  },
  play: async ({ canvasElement }) => {
    await within(canvasElement).findByTestId("chat-starters");
    await expect(within(canvasElement).queryByTestId("setup-sample")).toBeNull();
  },
};
