import type { Meta, StoryObj } from "@storybook/react-vite";
import { Button } from "@ui/atoms/button";
import { expect, within } from "storybook/test";
import { CollectionPage } from "./collection-page";

const meta = {
  title: "Templates/CollectionPage",
  component: CollectionPage,
  args: {
    title: "Agenten",
    count: 12,
    primary: <Button>+ Neu</Button>,
    children: <p className="text-sm text-muted-foreground">Sammlung …</p>,
  },
} satisfies Meta<typeof CollectionPage>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {
  tags: ["visual"],
  play: async ({ canvasElement }) => {
    await expect(within(canvasElement).getByRole("heading", { level: 1 })).toHaveTextContent(
      "Agenten12",
    );
  },
};
export const WithoutCount: Story = { args: { count: undefined } };
