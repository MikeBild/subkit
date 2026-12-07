import type { Meta, StoryObj } from "@storybook/react-vite";
import { atomsSamples } from "../i18n/samples/atoms";
import { Mono, Panel, Pill } from "./pill";

const s = atomsSamples.de;

const meta = {
  title: "Atoms/Pill",
  component: Pill,
  tags: ["visual"],
  args: { tone: "success", children: s.pill.success },
  argTypes: {
    tone: { control: "select", options: ["success", "warning", "danger", "info", "neutral"] },
  },
} satisfies Meta<typeof Pill>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Success: Story = {};

export const AllTones: Story = {
  parameters: { a11y: { test: "todo" } },
  render: () => (
    <div className="flex flex-wrap gap-2">
      <Pill tone="success">{s.pill.success}</Pill>
      <Pill tone="warning">{s.pill.warning}</Pill>
      <Pill tone="danger">{s.pill.danger}</Pill>
      <Pill tone="info">{s.pill.info}</Pill>
      <Pill tone="neutral">{s.pill.neutral}</Pill>
    </div>
  ),
};

export const LongText: Story = { args: { tone: "warning", children: s.pill.long } };

export const MonoText: Story = { render: () => <Mono>{s.mono}</Mono> };

export const PanelWithContent: Story = {
  render: () => (
    <Panel className="max-w-md">
      <div className="mb-2 flex items-center justify-between gap-2">
        <h3 className="font-semibold">{s.panelTitle}</h3>
        <Pill tone="success">{s.pill.success}</Pill>
      </div>
      <p className="text-sm text-muted-foreground">{s.panelBody}</p>
      <Mono className="mt-3 block">{s.mono}</Mono>
    </Panel>
  ),
};
