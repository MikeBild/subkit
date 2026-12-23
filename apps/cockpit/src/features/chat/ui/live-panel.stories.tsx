import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, fn, userEvent, within } from "storybook/test";
import { storyText, withI18n } from "@/lib/story-i18n";
import type { LiveViewState } from "../hooks/live-view";
import type { LiveSession } from "../model/live-view";
import { ChatLivePanel } from "./live-panel";

const IMAGE = `data:image/svg+xml,${encodeURIComponent(
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1280 720"><rect width="1280" height="720" fill="#f4f4f5"/><rect x="60" y="60" width="520" height="48" fill="#a1a1aa"/><rect x="60" y="160" width="360" height="420" fill="#d4d4d8"/><rect x="460" y="160" width="360" height="420" fill="#d4d4d8"/><rect x="860" y="160" width="360" height="420" fill="#18181b"/></svg>',
)}`;

const LIVE: LiveSession = {
  sessionId: "conv-1",
  capability: "browser",
  status: "running",
  app: null,
  appAsk: null,
  page: { url: "https://shop.example/coffee", title: "Coffee makers" },
  steps: [
    { id: "1", kind: "browser.open", host: "shop.example", status: "done" },
    { id: "2", kind: "browser.press", host: "shop.example", status: "done" },
    { id: "3", kind: "browser.snapshot", host: "shop.example", status: "done" },
    { id: "4", kind: "browser.snapshot", host: "shop.example", status: "done" },
    { id: "5", kind: "browser.fill", host: "shop.example", status: "running" },
  ],
  image: { version: 1, at: Date.parse("2026-12-19T09:41:07Z") },
  imageMissing: null,
  injection: false,
  stoppable: true,
};

const view = (live: Partial<LiveSession> = {}, local = true) => ({
  live: { ...LIVE, ...live },
  imageUrl: local ? IMAGE : null,
  local,
  stop: fn(),
  handBack: local ? fn() : null,
  takeover: null as LiveViewState["takeover"],
});

const meta = {
  title: "Features/Chat/LivePanel",
  component: ChatLivePanel,
  decorators: [
    withI18n,
    (Story) => (
      <div className="w-80 p-4">
        <Story />
      </div>
    ),
  ],
  args: { view: view() },
} satisfies Meta<typeof ChatLivePanel>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Running: Story = {
  tags: ["visual"],
  play: async ({ canvasElement, args, globals }) => {
    const canvas = within(canvasElement);
    await userEvent.click(canvas.getByTestId("chat-live-stop"));
    await expect(args.view.stop).toHaveBeenCalledOnce();
    await expect(canvas.getByTestId("chat-live-steps").children).toHaveLength(4);
    await expect(canvas.getByTestId("chat-live-status")).toHaveTextContent(
      storyText(globals, "chat.live.status.running"),
    );
  },
};

export const Starting: Story = {
  tags: ["visual"],
  args: { view: { ...view({ image: null, steps: [], page: null }), imageUrl: null } },
};

export const Asking: Story = { tags: ["visual"], args: { view: view({ status: "asking" }) } };

export const Handover: Story = {
  tags: ["visual"],
  args: { view: view({ status: "handover", imageMissing: "secure_focus" }) },
  play: async ({ canvasElement, args, globals }) => {
    await expect(within(canvasElement).getByTestId("chat-live-handover-hint")).toHaveTextContent(
      storyText(globals, "chat.live.handoverHint"),
    );
    await userEvent.click(within(canvasElement).getByTestId("chat-live-hand-back"));
    await expect(args.view.handBack).toHaveBeenCalledOnce();
  },
};

export const InControl: Story = {
  tags: ["visual"],
  args: {
    view: {
      ...view({ status: "handover" }),
      takeover: {
        phase: "live",
        onReconnect: fn(),
        image: { src: IMAGE, width: 1280, height: 720, url: "https://shop.example/login" },
        onInput: fn(),
      },
    },
  },
  play: async ({ canvasElement, args }) => {
    const canvas = within(canvasElement);
    const page = canvas.getByTestId("chat-takeover-page");
    await userEvent.click(page);
    await userEvent.type(page, "ab{Tab}", { skipClick: true });
    const onInput = args.view.takeover?.onInput;
    await expect(onInput).toHaveBeenCalledWith(expect.objectContaining({ action: "down" }));
    await expect(onInput).toHaveBeenCalledWith({ type: "text", text: "a" });
    await expect(onInput).toHaveBeenCalledWith({ type: "key", key: "Tab", shift: false });
    await userEvent.click(canvas.getByTestId("chat-live-hand-back"));
    await expect(args.view.handBack).toHaveBeenCalledOnce();
  },
};

export const TakeoverConnecting: Story = {
  tags: ["visual"],
  args: {
    view: {
      ...view({ status: "handover" }),
      takeover: { phase: "connecting", image: null, onInput: fn(), onReconnect: fn() },
    },
  },
};

export const ConnectionLost: Story = { tags: ["visual"], args: { view: view({ status: "lost" }) } };

export const Finished: Story = {
  tags: ["visual"],
  args: { view: view({ status: "finished", stoppable: false, injection: true }) },
};

export const OnTheWeb: Story = { tags: ["visual"], args: { view: view({ image: null }, false) } };

export const TakeoverLost: Story = {
  tags: ["visual"],
  args: {
    view: {
      ...view({ status: "handover" }),
      takeover: { phase: "lost", image: null, onInput: fn(), onReconnect: fn() },
    },
  },
  play: async ({ canvasElement, args }) => {
    await userEvent.click(within(canvasElement).getByTestId("chat-takeover-retry"));
    await expect(args.view.takeover?.onReconnect).toHaveBeenCalledOnce();
  },
};

export const HandoverEnded: Story = {
  tags: ["visual"],
  args: {
    view: view({
      status: "running",
      imageMissing: "unavailable",
      steps: [
        { id: "1", kind: "browser.open", host: "shop.example", status: "done" },
        { id: "2", kind: "browser.handover", host: "shop.example", status: "failed" },
        { id: "3", kind: "browser.snapshot", host: "shop.example", status: "running" },
      ],
    }),
  },
  play: async ({ canvasElement, globals }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByTestId("chat-live-handover-ended")).toHaveTextContent(
      storyText(globals, "chat.live.handoverEnded"),
    );
    await expect(canvas.queryByTestId("chat-live-handover-hint")).toBeNull();
    await expect(canvas.queryByTestId("chat-live-hand-back")).toBeNull();
  },
};
