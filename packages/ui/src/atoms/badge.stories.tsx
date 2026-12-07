import type { Meta, StoryObj } from "@storybook/react-vite";
import { atomsSamples } from "../i18n/samples/atoms";
import { Badge } from "./badge";

const s = atomsSamples.de.badge;

const meta = {
  title: "Atoms/Badge",
  component: Badge,
  tags: ["visual"],
  args: { children: s.live, variant: "default" },
  argTypes: {
    variant: {
      control: "select",
      options: ["default", "secondary", "destructive", "outline", "ghost", "link"],
    },
  },
} satisfies Meta<typeof Badge>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {};

export const Secondary: Story = { args: { variant: "secondary", children: s.draft } };

export const Destructive: Story = { args: { variant: "destructive", children: s.failed } };

export const OutlineWithDot: Story = {
  args: { variant: "outline", dot: true, children: s.paused },
};

export const AllVariants: Story = {
  render: () => (
    <div className="flex flex-wrap gap-2">
      <Badge>{s.live}</Badge>
      <Badge variant="secondary">{s.draft}</Badge>
      <Badge variant="destructive">{s.failed}</Badge>
      <Badge variant="outline" dot>
        {s.paused}
      </Badge>
      <Badge variant="ghost">{s.draft}</Badge>
      <Badge variant="link">{s.live}</Badge>
    </div>
  ),
};
