import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, within } from "storybook/test";
import { moleculesASamples } from "../i18n/samples/molecules-a";
import { type ChatTimeSide, chatTimeMarks } from "../lib/chat-time";
import { useI18n } from "../lib/ui-context";
import { ChatBubble } from "./chat-bubble";
import { ChatDaySeparator, ChatTime } from "./chat-time";

const BERLIN = "Europe/Berlin";
const NEW_YORK = "America/New_York";

const meta = {
  title: "Molecules/ChatTime",
  component: ChatTime,
  tags: ["visual"],
  args: { at: "2026-12-05T08:28:00Z", timeZone: BERLIN },
  decorators: [(Story) => <div className="max-w-2xl">{Story()}</div>],
} satisfies Meta<typeof ChatTime>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Time: Story = {
  play: async ({ canvasElement }) => {
    const time = canvasElement.querySelector("time");
    await expect(time).toHaveTextContent("09:28");
    await expect(time).toHaveAttribute("datetime", "2026-12-05T08:28:00.000Z");
    await expect(time?.getAttribute("title")).toContain("MEZ");
  },
};

export const TimeOnAnswerSide: Story = { args: { align: "end" } };

export const TimeInNewYork: Story = {
  args: { timeZone: NEW_YORK },
  globals: { locale: "en" },
  play: async ({ canvasElement }) => {
    const time = canvasElement.querySelector("time");
    await expect(time?.textContent?.replace(/\s/g, " ")).toBe("3:28 AM");
    await expect(time?.getAttribute("title")).toContain("EST");
  },
};

export const DaySeparators: Story = {
  render: () => (
    <div className="grid gap-4">
      <ChatDaySeparator at="2026-12-05T08:00:00Z" timeZone={BERLIN} />
      <ChatDaySeparator at="2026-12-04T08:00:00Z" timeZone={BERLIN} />
      <ChatDaySeparator at="2026-12-01T08:00:00Z" timeZone={BERLIN} />
    </div>
  ),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByText("Heute")).toHaveAttribute("datetime", "2026-12-05");
    await expect(canvas.getByText("Gestern")).toHaveAttribute("datetime", "2026-12-04");
    await expect(canvas.getByText("Di., 1. Dez. 2026")).toHaveAttribute("datetime", "2026-12-01");
  },
};

export const DaySeparatorsEnglish: Story = {
  ...DaySeparators,
  globals: { locale: "en" },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByText("Today")).toBeVisible();
    await expect(canvas.getByText("Yesterday")).toBeVisible();
    await expect(canvas.getByText("Tue, Dec 1, 2026")).toBeVisible();
  },
};

const THREAD: readonly {
  at: string;
  side: ChatTimeSide;
  text: "question" | "answer" | "follow" | "reply" | "long";
}[] = [
  { at: "2026-12-04T16:40:00Z", side: "answer", text: "question" },
  { at: "2026-12-04T16:41:00Z", side: "subkit", text: "answer" },
  { at: "2026-12-04T23:30:00Z", side: "answer", text: "reply" },
  { at: "2026-12-05T08:12:00Z", side: "answer", text: "question" },
  { at: "2026-12-05T08:13:00Z", side: "answer", text: "reply" },
  { at: "2026-12-05T08:13:30Z", side: "subkit", text: "follow" },
  { at: "2026-12-05T08:15:00Z", side: "subkit", text: "long" },
];

function Thread({ timeZone }: { timeZone: string }) {
  const { lang } = useI18n();
  const s = moleculesASamples[lang].chat;
  const marks = chatTimeMarks(THREAD, timeZone);
  return (
    <div className="grid gap-4">
      {THREAD.map((entry, index) => {
        const mark = marks[index];
        const previous = THREAD[index - 1];
        const continued = !mark?.day && !mark?.time && previous?.side === entry.side;
        return (
          <div key={entry.at}>
            {mark?.day ? (
              <ChatDaySeparator at={entry.at} timeZone={timeZone} className="mb-4" />
            ) : null}
            {mark?.time ? (
              <ChatTime
                at={entry.at}
                timeZone={timeZone}
                align={entry.side === "answer" ? "end" : "start"}
              />
            ) : null}
            <ChatBubble
              answer={entry.side === "answer"}
              continued={continued}
              author={entry.side === "answer" ? s.author : undefined}
            >
              {s[entry.text]}
            </ChatBubble>
          </div>
        );
      })}
    </div>
  );
}

export const GroupedThread: Story = {
  render: () => <Thread timeZone={BERLIN} />,
  play: async ({ canvasElement }) => {
    const days = canvasElement.querySelectorAll('[data-slot="chat-day-separator"]');
    await expect([...days].map((day) => day.textContent)).toEqual(["Gestern", "Heute"]);
    const times = canvasElement.querySelectorAll('[data-slot="chat-time"] time');
    await expect([...times].map((time) => time.textContent)).toEqual([
      "17:40",
      "17:41",
      "00:30",
      "09:12",
      "09:13",
    ]);
  },
};

export const GroupedThreadEnglish: Story = {
  render: () => <Thread timeZone={BERLIN} />,
  globals: { locale: "en" },
  play: async ({ canvasElement }) => {
    const days = canvasElement.querySelectorAll('[data-slot="chat-day-separator"]');
    await expect([...days].map((day) => day.textContent)).toEqual(["Yesterday", "Today"]);
  },
};

export const GroupedThreadInNewYork: Story = {
  render: () => <Thread timeZone={NEW_YORK} />,
  globals: { locale: "en" },
  play: async ({ canvasElement }) => {
    const days = canvasElement.querySelectorAll('[data-slot="chat-day-separator"]');
    await expect([...days].map((day) => day.textContent)).toEqual(["Yesterday", "Today"]);
    const times = canvasElement.querySelectorAll('[data-slot="chat-time"] time');
    await expect([...times].map((time) => time.textContent?.replace(/\s/g, " "))).toEqual([
      "11:40 AM",
      "11:41 AM",
      "6:30 PM",
      "3:12 AM",
      "3:13 AM",
    ]);
  },
};
