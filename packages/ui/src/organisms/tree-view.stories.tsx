import type { Meta, StoryObj } from "@storybook/react-vite";
import { de } from "@ui/i18n/de";
import { expect, userEvent, within } from "storybook/test";
import { type TreeNode, TreeView } from "./tree-view";

const many: TreeNode[] = Array.from({ length: 80 }, (_, index) => ({
  id: `/items/${index}`,
  label: String(index),
  value: `Item ${index}`,
}));

const meta = {
  title: "Organisms/TreeView",
  component: TreeView,
  tags: ["visual"],
  args: {
    label: "customer.json",
    nodes: [
      { id: "/id", label: "id", value: "cus_1042" },
      { id: "/name", label: "name", value: "Acme GmbH" },
      {
        id: "/address",
        label: "address",
        hint: "3 fields",
        children: [
          { id: "/address/city", label: "city", value: "Berlin" },
          { id: "/address/country", label: "country", value: "DE" },
          {
            id: "/address/geo",
            label: "geo",
            hint: "2 fields",
            children: [
              { id: "/address/geo/lat", label: "lat", value: "52.52" },
              { id: "/address/geo/lng", label: "lng", value: "13.40" },
            ],
          },
        ],
      },
    ],
  },
} satisfies Meta<typeof TreeView>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Collapsed: Story = {
  args: { openDepth: 0 },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const address = canvas.getByRole("button", { name: "address" });
    await expect(address).toHaveAttribute("aria-expanded", "false");
    await expect(canvas.queryByText("Berlin")).toBeNull();
    address.focus();
    await userEvent.keyboard("{Enter}");
    await expect(canvas.getByText("Berlin")).toBeVisible();
  },
};

export const Expanded: Story = {
  args: { openDepth: 3 },
  play: async ({ canvasElement }) => {
    await expect(within(canvasElement).getByText("13.40")).toBeVisible();
  },
};

export const LongListShowsMore: Story = {
  args: {
    nodes: [{ id: "/items", label: "items", hint: "80 items", children: many }],
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.queryByText("Item 60")).toBeNull();
    await userEvent.click(canvas.getByRole("button", { name: de.catalog.result.more(30) }));
    await expect(canvas.getByText("Item 79")).toBeVisible();
  },
};
