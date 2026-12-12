import type { Meta, StoryObj } from "@storybook/react-vite";
import { atomsSamples } from "../i18n/samples/atoms";
import { Checkbox } from "./checkbox";
import { Label } from "./label";

const s = atomsSamples.de;

const meta = {
  title: "Atoms/Label",
  component: Label,
  tags: ["visual"],
  args: { children: s.input.label },
} satisfies Meta<typeof Label>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {};

export const WithDisabledPeer: Story = {
  render: () => (
    <div className="flex items-center gap-2">
      <Checkbox id="archive" disabled />
      <Label htmlFor="archive">{s.checkbox.archive}</Label>
    </div>
  ),
};
