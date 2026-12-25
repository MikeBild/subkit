import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, fn, screen, userEvent, within } from "storybook/test";
import { withI18n } from "@/lib/story-i18n";
import { TakeoverView } from "./takeover-view";

const PAGE = `data:image/svg+xml,${encodeURIComponent(
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1280 720"><rect width="1280" height="720" fill="#f4f4f5"/><rect x="440" y="200" width="400" height="56" fill="#d4d4d8"/><rect x="440" y="280" width="400" height="56" fill="#d4d4d8"/><rect x="440" y="360" width="400" height="56" fill="#18181b"/></svg>',
)}`;

const meta = {
  title: "Features/Chat/TakeoverView",
  component: TakeoverView,
  decorators: [
    withI18n,
    (Story) => (
      <div className="w-80 p-4">
        <Story />
      </div>
    ),
  ],
  args: {
    phase: "live",
    image: { src: PAGE, width: 1280, height: 720, url: "https://shop.example/login" },
    onInput: fn(),
    onReconnect: fn(),
  },
} satisfies Meta<typeof TakeoverView>;

export default meta;
type Story = StoryObj<typeof meta>;

export const InControl: Story = {
  tags: ["visual"],
  play: async ({ canvas, args }) => {
    await userEvent.click(canvas.getByTestId("chat-takeover-reload"));
    await expect(args.onInput).toHaveBeenCalledWith({ type: "reload" });
  },
};

export const Enlarged: Story = {
  play: async ({ canvas, args }) => {
    await userEvent.click(canvas.getByTestId("chat-takeover-enlarge"));
    const dialog = within(await screen.findByRole("dialog"));
    await userEvent.click(dialog.getByTestId("chat-takeover-back"));
    await expect(args.onInput).toHaveBeenCalledWith({ type: "back" });
  },
};

export const ClickSendsPendingTextFirst: Story = {
  play: async ({ canvas, args }) => {
    const area = canvas.getByTestId<HTMLTextAreaElement>("chat-takeover-page");
    area.value = "né";
    await userEvent.click(area);
    const sent = (args.onInput as ReturnType<typeof fn>).mock.calls.map(([input]) => input);
    const text = sent.findIndex((input) => input.type === "text");
    const down = sent.findIndex((input) => input.type === "pointer" && input.action === "down");
    await expect(text).toBeGreaterThanOrEqual(0);
    await expect(down).toBeGreaterThan(text);
    await expect(area.value).toBe("");
  },
};

export const InsecurePage: Story = {
  tags: ["visual"],
  args: { image: { src: PAGE, width: 1280, height: 720, url: "http://shop.example/login" } },
};

export const Connecting: Story = { args: { phase: "connecting", image: null } };

export const Lost: Story = {
  args: { phase: "lost", image: null },
  play: async ({ canvas, args }) => {
    await userEvent.click(canvas.getByTestId("chat-takeover-retry"));
    await expect(args.onReconnect).toHaveBeenCalledOnce();
  },
};
