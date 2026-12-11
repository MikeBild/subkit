import type { Meta, StoryObj } from "@storybook/react-vite";
import { atomsSamples } from "../i18n/samples/atoms";
import { Separator } from "./separator";

const s = atomsSamples.de.separator;

const meta = {
  title: "Atoms/Separator",
  component: Separator,
  tags: ["visual"],
} satisfies Meta<typeof Separator>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Horizontal: Story = {
  render: (args) => (
    <div className="w-80 space-y-3 text-sm">
      <p>{s.left}</p>
      <Separator {...args} />
      <p>{s.right}</p>
    </div>
  ),
};

export const Vertical: Story = {
  render: () => (
    <div className="flex h-6 items-center gap-3 text-sm">
      <span>{s.left}</span>
      <Separator orientation="vertical" />
      <span>{s.right}</span>
    </div>
  ),
};
