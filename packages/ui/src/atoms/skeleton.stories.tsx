import type { Meta, StoryObj } from "@storybook/react-vite";
import { BubbleSkeleton, PageSkeleton, Skel, Skeleton } from "./skeleton";

const meta = {
  title: "Atoms/Skeleton",
  component: Skeleton,
  tags: ["visual"],
  args: { className: "h-4 w-48" },
} satisfies Meta<typeof Skeleton>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Line: Story = {};

export const Parts: Story = {
  render: () => (
    <div className="w-96 space-y-4">
      <Skel.Header />
      <Skel.Strip />
      <Skel.Card />
      <Skel.Connection />
      <div className="rounded-xl border">
        <Skel.Row />
        <Skel.Row />
      </div>
    </div>
  ),
};

export const Bubble: Story = { render: () => <BubbleSkeleton /> };

export const PageList: Story = { render: () => <PageSkeleton shape="list" /> };

export const PageDetail: Story = { render: () => <PageSkeleton shape="detail" /> };

export const PageOverview: Story = { render: () => <PageSkeleton shape="overview" /> };

export const PageChat: Story = { render: () => <PageSkeleton shape="chat" /> };

export const PageChart: Story = { render: () => <PageSkeleton shape="chart" /> };
