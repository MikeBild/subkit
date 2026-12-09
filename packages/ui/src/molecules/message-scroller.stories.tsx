import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, waitFor, within } from "storybook/test";
import { moleculesBSamples } from "../i18n/samples/molecules-b";
import { Message, MessageContent, MessageHeader } from "./message";
import {
  MessageScroller,
  MessageScrollerButton,
  MessageScrollerContent,
  MessageScrollerItem,
  MessageScrollerProvider,
  MessageScrollerViewport,
} from "./message-scroller";

const s = moleculesBSamples.de.messages;

function Transcript({ count }: { count: number }) {
  return (
    <MessageScrollerProvider autoScroll>
      <MessageScroller className="h-80 rounded-xl border">
        <MessageScrollerViewport className="px-4 py-4" tabIndex={0} aria-label={s.assistant}>
          <MessageScrollerContent>
            {Array.from({ length: count }, (_, index) => (
              <MessageScrollerItem key={index} data-testid="scroller-item">
                <Message align={index % 2 === 0 ? "end" : "start"}>
                  <MessageContent>
                    <MessageHeader>{index % 2 === 0 ? s.you : s.assistant}</MessageHeader>
                    <div className="rounded-2xl bg-muted px-4 py-2.5">
                      {index % 2 === 0 ? s.question : s.long}
                    </div>
                  </MessageContent>
                </Message>
              </MessageScrollerItem>
            ))}
          </MessageScrollerContent>
        </MessageScrollerViewport>
        <MessageScrollerButton label={s.scrollDown} />
      </MessageScroller>
    </MessageScrollerProvider>
  );
}

const meta = {
  title: "Molecules/MessageScroller",
  component: Transcript,
  args: { count: 12 },
  decorators: [
    (Story) => (
      <div className="max-w-xl">
        <Story />
      </div>
    ),
  ],
} satisfies Meta<typeof Transcript>;

export default meta;
type Story = StoryObj<typeof meta>;

export const ManyMessages: Story = {};

export const Empty: Story = { args: { count: 0 }, tags: ["visual"] };

export const SingleMessage: Story = { args: { count: 1 }, tags: ["visual"] };

export const StartsAtLatestMessage: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const viewport = canvasElement.querySelector<HTMLElement>(
      "[data-slot=message-scroller-viewport]",
    );
    await expect(viewport).not.toBeNull();
    if (!viewport) return;
    await expect(viewport.scrollHeight).toBeGreaterThan(viewport.clientHeight);
    await waitFor(() =>
      expect(viewport.scrollTop + viewport.clientHeight).toBeGreaterThanOrEqual(
        viewport.scrollHeight - 2,
      ),
    );
    await expect(canvas.getAllByTestId("scroller-item")).toHaveLength(12);
    await expect(
      canvas.getByRole("button", { name: s.scrollDown, hidden: true }),
    ).toBeInTheDocument();
  },
};
