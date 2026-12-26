import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, fn, userEvent, within } from "storybook/test";
import { storyText, withI18n } from "@/lib/story-i18n";
import { type HandoverPage, HandoverPageContext } from "../hooks/handover-page";
import type { ChatChoice, ChatHandover } from "../model/choice";
import { ChatHandoverCard } from "./handover-card";

const PAGE = `data:image/svg+xml,${encodeURIComponent(
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1280 720"><rect width="1280" height="720" fill="#f4f4f5"/><rect x="440" y="200" width="400" height="56" fill="#d4d4d8"/><rect x="440" y="280" width="400" height="56" fill="#d4d4d8"/><rect x="440" y="360" width="400" height="56" fill="#18181b"/></svg>',
)}`;

const REASON =
  "Please sign in to shop.example. Without a sign-in the page does not show your last invoice.";

const HANDOVER: ChatHandover = {
  device_id: "d1",
  capability: "browser",
  reason: REASON,
  website: "https://shop.example",
  askedAt: null,
  limited: false,
};

const CHOICE: ChatChoice = {
  id: "card-1",
  toolCallId: "call-1",
  question: REASON,
  options: [],
  expiresAt: "2099-01-01T10:00:00Z",
  multiple: false,
  min: 0,
  max: 1,
  handover: HANDOVER,
};

const page = (state: HandoverPage["state"], shown = false): HandoverPage => ({
  state,
  open: fn(),
  close: fn(),
  takeover:
    state === "open"
      ? {
          phase: shown ? "live" : "connecting",
          image: shown
            ? { src: PAGE, width: 1280, height: 720, url: "https://shop.example/login" }
            : null,
          onInput: fn(),
          onReconnect: fn(),
        }
      : null,
});

interface Args {
  page: HandoverPage | null;
  handover: ChatHandover;
  onAnswer: (id: string, answer: unknown) => void;
  busy: boolean;
}

const meta = {
  title: "Features/Chat/HandoverCard",
  decorators: [
    withI18n,
    (Story) => (
      <div className="w-[min(100%,42rem)] p-4">
        <Story />
      </div>
    ),
  ],
  args: { page: page("closed"), handover: HANDOVER, onAnswer: fn(), busy: false },
  render: (args) => (
    <HandoverPageContext value={args.page}>
      <ChatHandoverCard
        choice={CHOICE}
        handover={args.handover}
        busy={args.busy}
        error={false}
        onAnswer={args.onAnswer}
        testId="card"
      />
    </HandoverPageContext>
  ),
} satisfies Meta<Args>;

export default meta;
type Story = StoryObj<Args>;

export const Waiting: Story = {
  tags: ["visual"],
  play: async ({ canvasElement, args, globals }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByTestId("card-reason")).toHaveTextContent("shop.example");
    await expect(canvas.getByTestId("card-waits")).toHaveTextContent(
      storyText(globals, "chat.handover.waits"),
    );
    await expect(canvas.queryByTestId("card-reload-note")).toBeNull();
    await userEvent.click(canvas.getByTestId("card-open"));
    await expect(args.page?.open).toHaveBeenCalledOnce();
    await userEvent.click(canvas.getByTestId("card-done"));
    await expect(args.onAnswer).toHaveBeenLastCalledWith("card-1", {
      kind: "one",
      value: "handed_back",
    });
    await userEvent.click(canvas.getByTestId("card-without"));
    await expect(args.onAnswer).toHaveBeenLastCalledWith("card-1", {
      kind: "one",
      value: "continue_without",
    });
    await userEvent.click(canvas.getByTestId("card-stop"));
    await expect(args.onAnswer).toHaveBeenLastCalledWith("card-1", {
      kind: "one",
      value: "stopped",
    });
  },
};

export const Opening: Story = { tags: ["visual"], args: { page: page("open") } };

export const PageOpen: Story = {
  tags: ["visual"],
  args: { page: page("open", true) },
  play: async ({ canvasElement, args }) => {
    const canvas = within(canvasElement);
    const surface = canvas.getByTestId("chat-takeover-page");
    await userEvent.click(surface);
    await userEvent.type(surface, "a{Tab}", { skipClick: true });
    await expect(args.page?.takeover?.onInput).toHaveBeenCalledWith({ type: "text", text: "a" });
    await expect(canvas.queryByTestId("card-open")).toBeNull();
    await userEvent.click(canvas.getByTestId("card-close"));
    await expect(args.page?.close).toHaveBeenCalledOnce();
    await expect(args.onAnswer).not.toHaveBeenCalled();
  },
};

export const PageClosed: Story = {
  tags: ["visual"],
  args: { page: page("ended") },
  play: async ({ canvasElement, globals }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByTestId("card-page-note")).toHaveTextContent(
      storyText(globals, "chat.handover.page.ended"),
    );
    await expect(canvas.getByTestId("card-open")).toBeEnabled();
  },
};

export const DeviceOffline: Story = { tags: ["visual"], args: { page: page("offline") } };

export const AfterLongWait: Story = {
  tags: ["visual"],
  args: { handover: { ...HANDOVER, askedAt: "2026-01-01T10:00:00Z" } },
  play: async ({ canvasElement }) => {
    await expect(within(canvasElement).getByTestId("card-reload-note")).toBeVisible();
  },
};

export const InATaskRun: Story = {
  tags: ["visual"],
  args: { handover: { ...HANDOVER, limited: true } },
};

export const InAnApp: Story = {
  tags: ["visual"],
  args: {
    page: null,
    handover: { ...HANDOVER, capability: "computer", website: null },
  },
};

export const Sending: Story = {
  args: { busy: true },
  play: async ({ canvasElement }) => {
    await expect(within(canvasElement).getByTestId("card-done")).toBeDisabled();
  },
};
