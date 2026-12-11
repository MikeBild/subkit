import type { Meta, StoryObj } from "@storybook/react-vite";
import { de } from "@ui/i18n/de";
import { expect, fn, userEvent, within } from "storybook/test";
import { InfiniteSentinel } from "./infinite-sentinel";

const fetchNextPage = fn();

const meta = {
  title: "Molecules/InfiniteSentinel",
  component: InfiniteSentinel,
  args: {
    testId: "list-more",
    infinite: { fetchNextPage, hasNextPage: true, isFetchingNextPage: false },
  },
} satisfies Meta<typeof InfiniteSentinel>;

export default meta;
type Story = StoryObj<typeof meta>;

export const More: Story = {
  tags: ["visual"],
  play: async ({ canvasElement }) => {
    await userEvent.click(within(canvasElement).getByRole("button", { name: "Weitere laden" }));
    await expect(fetchNextPage).toHaveBeenCalled();
  },
};

export const Fetching: Story = {
  tags: ["visual"],
  args: { infinite: { fetchNextPage, hasNextPage: true, isFetchingNextPage: true } },
  play: async ({ canvasElement }) => {
    await expect(within(canvasElement).getByRole("status")).toHaveTextContent(de.table.loadingMore);
  },
};
