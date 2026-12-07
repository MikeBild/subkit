import type { Meta, StoryObj } from "@storybook/react-vite";
import { Button } from "@ui/atoms/button";
import { RunBars } from "@ui/atoms/run-bars";
import { de } from "@ui/i18n/de";
import { deSamples as S } from "@ui/i18n/samples";
import { FlowDiagram } from "@ui/organisms/flow-diagram";
import { expect, fn, userEvent, within } from "storybook/test";
import { DetailAsideSkeleton, DetailPage, DetailPageSkeleton } from "./detail-page";

const meta = {
  title: "Templates/DetailPage",
  component: DetailPage,
  args: {
    title: "Rechnungen ablegen",
    meta: "Ein · letzter Lauf heute 06:00",
    onBack: fn(),
    actions: (
      <>
        <Button variant="outline">{S.change}</Button>
        <Button>{S.run}</Button>
      </>
    ),
    aside: <RunBars history={["success", "success", "fail", "success"]} size="large" />,
    children: (
      <FlowDiagram
        steps={[
          { label: S.daily },
          { label: "Mail", detail: "Rechnungen" },
          { label: "Drive", detail: "Ablegen" },
        ]}
      />
    ),
  },
} satisfies Meta<typeof DetailPage>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {
  tags: ["visual"],
  play: async ({ args, canvasElement }) => {
    await userEvent.click(within(canvasElement).getByRole("button", { name: de.shell.back }));
    await expect(args.onBack).toHaveBeenCalled();
  },
};
export const WithoutAside: Story = { args: { aside: undefined } };
export const Loading: Story = {
  tags: ["visual"],
  render: (args) => (
    <DetailPageSkeleton
      label={de.collection.loading}
      onBack={args.onBack}
      actions={2}
      aside={<DetailAsideSkeleton />}
    />
  ),
  play: async ({ args, canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByRole("status")).toHaveAttribute("aria-busy", "true");
    await userEvent.click(canvas.getByRole("button", { name: de.shell.back }));
    await expect(args.onBack).toHaveBeenCalled();
  },
};
