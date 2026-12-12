import type { Meta, StoryObj } from "@storybook/react-vite";
import { ENTITY_KINDS } from "@ui/lib/flow-vocabulary";
import { expect, within } from "storybook/test";
import { KindIcon } from "./kind-icon";

const meta = {
  title: "Atoms/KindIcon",
  component: KindIcon,
  args: { kind: "mail", size: "md", shape: "square" },
  argTypes: {
    kind: { control: "select", options: ENTITY_KINDS },
    size: { control: "inline-radio", options: ["xs", "sm", "md", "lg"] },
    shape: { control: "inline-radio", options: ["square", "circle"] },
  },
} satisfies Meta<typeof KindIcon>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = { tags: ["visual"] };

export const Labelled: Story = {
  args: { kind: "approval", shape: "circle", label: "Freigabe" },
  play: async ({ canvasElement }) => {
    await expect(within(canvasElement).getByRole("img", { name: "Freigabe" })).toBeVisible();
  },
};

export const AllKinds: Story = {
  tags: ["visual"],
  render: (args) => (
    <div className="flex flex-wrap gap-2">
      {ENTITY_KINDS.map((kind) => (
        <KindIcon key={kind} {...args} kind={kind} label={kind} />
      ))}
    </div>
  ),
  play: async ({ canvasElement }) => {
    await expect(within(canvasElement).getAllByRole("img").length).toBe(ENTITY_KINDS.length);
  },
};

export const InboxCircles: Story = {
  tags: ["visual"],
  render: () => (
    <div className="flex gap-2">
      {(["approval", "question", "error", "result", "collected"] as const).map((kind) => (
        <KindIcon key={kind} kind={kind} shape="circle" size="md" />
      ))}
    </div>
  ),
};
