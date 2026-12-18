import type { Decorator, Meta, StoryObj } from "@storybook/react-vite";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { expect, userEvent, waitFor } from "storybook/test";
import { SETUP_KEY } from "@/api/setup";
import { type StoryRequest, storyEngine } from "@/lib/story-engine";
import { withI18n } from "@/lib/story-i18n";
import { AskFirstSwitch } from "./ask-first-switch";

type Stored = { ask_before_writing: boolean; ask_before_writing_chosen: boolean };

let engine: ReturnType<typeof storyEngine> | null = null;
let stored: Stored = { ask_before_writing: true, ask_before_writing_chosen: false };

const withSetup: Decorator = (Story, context) => {
  const client = new QueryClient({ defaultOptions: { queries: { enabled: false } } });
  stored = (context.parameters.stored as Stored | undefined) ?? stored;
  client.setQueryData(SETUP_KEY, stored);
  return (
    <QueryClientProvider client={client}>
      <Story />
    </QueryClientProvider>
  );
};

const meta = {
  title: "Features/Rules/AskFirstSwitch",
  component: AskFirstSwitch,
  decorators: [withI18n, withSetup],
  args: { workspaceLink: true },
  parameters: { stored: { ask_before_writing: true, ask_before_writing_chosen: false } },
  beforeEach: () => {
    engine = storyEngine({
      "PUT /v1/identity/me/setup": ({ body }: StoryRequest) => {
        const choice = (body as { ask_before_writing: boolean | null }).ask_before_writing;
        stored =
          choice === null
            ? { ask_before_writing: true, ask_before_writing_chosen: false }
            : { ask_before_writing: choice, ask_before_writing_chosen: true };
        return stored;
      },
    });
    return () => engine?.restore();
  },
} satisfies Meta<typeof AskFirstSwitch>;

export default meta;
type Story = StoryObj<typeof meta>;

const switchOf = (canvas: { getByTestId: (id: string) => HTMLElement }) =>
  canvas.getByTestId("settings-rules-ask-first-switch");

export const FollowsWorkspace: Story = {
  tags: ["visual"],
  play: async ({ canvas }) => {
    await expect(switchOf(canvas)).toHaveAttribute("aria-checked", "true");
    await expect(canvas.getByTestId("settings-rules-ask-first-follows-workspace")).toBeVisible();
    await expect(canvas.getByTestId("settings-rules-ask-first-open-workspace")).toHaveAttribute(
      "href",
      expect.stringContaining("#approval-classes"),
    );
  },
};

export const MemberSeesNoWorkspaceLink: Story = {
  args: { workspaceLink: false },
  play: async ({ canvas }) => {
    await expect(canvas.getByTestId("settings-rules-ask-first-follows-workspace")).toBeVisible();
    await expect(canvas.queryByTestId("settings-rules-ask-first-open-workspace")).toBeNull();
  },
};

export const ChooseThenFollowWorkspaceAgain: Story = {
  play: async ({ canvas }) => {
    await userEvent.click(switchOf(canvas));
    await waitFor(() => expect(switchOf(canvas)).toHaveAttribute("aria-checked", "false"));
    await expect(canvas.getByTestId("settings-rules-ask-first-chosen")).toBeVisible();
    await userEvent.click(canvas.getByTestId("settings-rules-ask-first-follow-workspace"));
    await waitFor(() =>
      expect(canvas.getByTestId("settings-rules-ask-first-follows-workspace")).toBeVisible(),
    );
    await expect(switchOf(canvas)).toHaveAttribute("aria-checked", "true");
    await expect(engine?.sent.map((r) => r.body)).toEqual([
      { ask_before_writing: false },
      { ask_before_writing: null },
    ]);
  },
};

export const ChosenOff: Story = {
  parameters: { stored: { ask_before_writing: false, ask_before_writing_chosen: true } },
  play: async ({ canvas }) => {
    await expect(switchOf(canvas)).toHaveAttribute("aria-checked", "false");
    await expect(canvas.getByTestId("settings-rules-ask-first-chosen")).toBeVisible();
  },
};
