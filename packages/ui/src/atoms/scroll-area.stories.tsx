import type { Meta, StoryObj } from "@storybook/react-vite";
import { atomsSamples } from "../i18n/samples/atoms";
import { ScrollArea } from "./scroll-area";

const s = atomsSamples.de.scroll;

const meta = {
  title: "Atoms/ScrollArea",
  component: ScrollArea,
  tags: ["visual"],
  render: (args) => (
    <ScrollArea {...args} className="h-48 w-80 rounded-md border">
      <ul aria-label={s.label} className="p-3 text-sm">
        {Array.from({ length: 30 }, (_, i) => (
          <li key={i} className="border-b py-2 last:border-0">
            {s.run(i)}
          </li>
        ))}
      </ul>
    </ScrollArea>
  ),
} satisfies Meta<typeof ScrollArea>;

export default meta;
type Story = StoryObj<typeof meta>;

export const ManyItems: Story = { parameters: { a11y: { test: "todo" } } };
