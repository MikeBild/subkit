import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, fn, userEvent, waitFor, within } from "storybook/test";
import type { Bootstrap } from "@/api/client";
import { SessionContext } from "@/app/session-context";
import { StoryHarness } from "@/app/story-harness";
import { PromptInputProvider } from "@/components/ai-elements/prompt-input";
import { historyStorageKey } from "../model/composer-history";
import { ChatComposer } from "./composer";

const PRINCIPAL = "22222222-2222-4222-8222-222222222222";
const TENANT = "11111111-1111-4111-8111-111111111111";

const SESSION: Bootstrap = {
  principal: {
    id: PRINCIPAL,
    kind: "user",
    email: "mira@example.com",
    display_name: "Mira",
    role_name: "owner",
    is_owner: true,
    provider: "browser_session",
  },
  tenant: {
    id: TENANT,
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
  ai_access: { configured: true, provider: "anthropic", model: null, own_key: false },
  identity_memberships: false,
  local_sign_in: true,
  permissions: ["conversation:write"],
  csrf_token: "csrf",
  version: "14.10.5",
  oauth_callback_url: null,
  recent_conversations: [],
};

const SENT = [
  { text: "Zeig mir die offenen Rechnungen", at: Date.parse("2026-12-05T09:10:00Z") },
  { text: "Fasse die letzte Mail zusammen", at: Date.parse("2026-12-05T09:20:00Z") },
];

const meta = {
  title: "Features/Chat/Composer",
  component: ChatComposer,
  beforeEach: () => {
    window.localStorage.removeItem(historyStorageKey(TENANT, PRINCIPAL));
  },
  args: {
    disabled: false,
    status: "ready",
    placeholder: "Nachricht an SubKit",
    attachments: [],
    onAttach: fn(),
    onRemoveAttachment: fn(),
    onOpenAttachment: fn(),
    onSend: fn(async () => true),
    onStop: fn(),
    restoreRef: { current: null },
    answer: null,
    sent: SENT,
  },
  render: (args, context) => (
    <SessionContext.Provider value={SESSION}>
      <StoryHarness locale={context.globals.locale === "en" ? "en" : "de"} seed={[]}>
        {() => (
          <div className="max-w-xl">
            <PromptInputProvider>
              <ChatComposer {...args} />
            </PromptInputProvider>
          </div>
        )}
      </StoryHarness>
    </SessionContext.Provider>
  ),
} satisfies Meta<typeof ChatComposer>;

export default meta;
type Story = StoryObj<typeof meta>;

async function field(canvasElement: HTMLElement): Promise<HTMLTextAreaElement> {
  const input = await within(canvasElement).findByTestId("chat-composer-input");
  return input as HTMLTextAreaElement;
}

export const RecallsPreviousMessages: Story = {
  play: async ({ canvasElement }) => {
    const input = await field(canvasElement);
    await userEvent.click(input);
    await userEvent.type(input, "Entwurf");
    await userEvent.keyboard("{ArrowUp}");
    await expect(input).toHaveValue("Fasse die letzte Mail zusammen");
    await userEvent.keyboard("{ArrowUp}");
    await expect(input).toHaveValue("Zeig mir die offenen Rechnungen");
    await userEvent.keyboard("{ArrowDown}");
    await expect(input).toHaveValue("Fasse die letzte Mail zusammen");
    await userEvent.keyboard("{ArrowDown}");
    await expect(input).toHaveValue("Entwurf");
    await expect(input.selectionStart).toBe("Entwurf".length);
    await userEvent.keyboard("{ArrowUp}");
    await userEvent.keyboard("{Escape}");
    await expect(input).toHaveValue("Entwurf");
    await expect(input).toHaveFocus();
  },
};

export const RecallsWhatWasJustSent: Story = {
  args: { sent: [] },
  play: async ({ args, canvasElement }) => {
    const input = await field(canvasElement);
    await userEvent.click(input);
    await userEvent.type(input, "Neue Frage{Enter}");
    await waitFor(() => expect(args.onSend).toHaveBeenCalled());
    await expect(input).toHaveValue("");
    await userEvent.keyboard("{ArrowUp}");
    await expect(input).toHaveValue("Neue Frage");
  },
};

export const LeavesArrowsToTheMentionPicker: Story = {
  play: async ({ canvasElement }) => {
    const input = await field(canvasElement);
    await userEvent.click(input);
    await userEvent.type(input, "@");
    await userEvent.keyboard("{ArrowUp}");
    await expect(input).toHaveValue("@");
    await userEvent.keyboard("{Escape}");
    await expect(input).toHaveValue("@");
    await waitFor(() =>
      expect(canvasElement.ownerDocument.querySelector('[role="listbox"]')).toBeNull(),
    );
  },
};
