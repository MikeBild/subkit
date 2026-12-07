import type { Meta, StoryObj } from "@storybook/react-vite";
import type { Tone } from "@ui/atoms/pill";
import { organismsSamples } from "@ui/i18n/samples/organisms";
import { CheckCircle2, Hand, Pencil, Plug, XCircle } from "lucide-react";
import { expect, within } from "storybook/test";
import {
  dayKey,
  dayLabel,
  Timeline,
  type TimelineItem,
  TimelineRow,
  TimelineSkeleton,
} from "./timeline";

const s = organismsSamples.de.timeline;
const tones: Tone[] = ["success", "info", "danger", "neutral", "warning"];
const icons = [CheckCircle2, Hand, XCircle, Pencil, Plug] as const;
const times = [
  "2026-12-05T08:00:00Z",
  "2026-12-05T07:58:00Z",
  "2026-12-04T08:00:00Z",
  "2026-12-04T07:10:00Z",
  "2026-12-02T16:42:00Z",
];

const items: TimelineItem[] = s.items.map((item, index) => ({
  id: `event-${index}`,
  at: times[index] ?? "2026-12-01T08:00:00Z",
  tone: tones[index] ?? "neutral",
  icon: icons[index],
  content: (
    <>
      <p className="text-sm font-medium">{item.title}</p>
      <p className="text-sm text-muted-foreground">{item.body}</p>
    </>
  ),
}));

const time = (iso: string) => iso.slice(11, 16);

const meta = {
  title: "Organisms/Timeline",
  component: Timeline,
  args: { items, lang: "de", time },
  tags: ["visual"],
} satisfies Meta<typeof Timeline>;

export default meta;
type Story = StoryObj<typeof meta>;

export const GroupedByDay: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getAllByRole("list")).toHaveLength(3);
    await expect(canvas.getAllByRole("listitem")).toHaveLength(5);
  },
};

export const English: Story = { args: { lang: "en" } };

export const Highlighted: Story = {
  args: { items: items.map((item, index) => (index === 2 ? { ...item, highlight: true } : item)) },
};

export const WithoutIcons: Story = {
  args: { items: items.map(({ icon: _icon, ...item }) => item) },
};

export const Empty: Story = { args: { items: [] } };

export const ManyItems: Story = {
  args: {
    items: Array.from({ length: 4 }, (_, round) =>
      items.map((item) => ({ ...item, id: `${item.id}-${round}` })),
    ).flat(),
  },
};

export const PlainAccentByKind: Story = {
  tags: ["visual"],
  args: {
    testId: "timeline-kinds",
    groupOf: (item: TimelineItem) => ({
      key: dayKey(item.at),
      label: dayLabel(item.at, "de", Date.parse("2026-12-05T12:00:00Z")),
    }),
    items: items.map((item, index) => ({
      ...item,
      plain: true,
      accent: tones[index] ?? "neutral",
      testId: `kind-${index}`,
      content: (
        <TimelineRow
          title={s.items[index]?.title ?? ""}
          meta={s.items[index]?.body}
          onOpen={() => undefined}
          testId={`kind-${index}`}
        />
      ),
    })),
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getAllByRole("heading", { level: 3 })).toHaveLength(3);
    await expect(canvas.getByTestId("kind-0-open")).toBeVisible();
  },
};

export const LoadingPlain: Story = {
  tags: ["visual"],
  render: () => <TimelineSkeleton plain groups={2} rows={3} label="Wird geladen …" />,
};

export const LoadingFramed: Story = {
  tags: ["visual"],
  render: () => <TimelineSkeleton rows={3} label="Wird geladen …" />,
};

export const LoadingBoxed: Story = {
  tags: ["visual"],
  render: () => <TimelineSkeleton plain boxed groups={2} rows={3} label="Wird geladen …" />,
};
