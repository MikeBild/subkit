import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, fn, userEvent, within } from "storybook/test";
import { Button } from "../atoms/button";
import { moleculesBSamples } from "../i18n/samples/molecules-b";
import { StatusStrip } from "./status-strip";

const s = moleculesBSamples.de.strip;
const onReconnect = fn();

const meta = {
  title: "Molecules/StatusStrip",
  component: StatusStrip,
  tags: ["visual"],
  args: { tone: "success", children: s.success },
  argTypes: {
    tone: { control: "select", options: ["success", "info", "warning", "danger", "neutral"] },
  },
} satisfies Meta<typeof StatusStrip>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Success: Story = {};

export const Info: Story = { args: { tone: "info", children: s.info } };

export const Warning: Story = { args: { tone: "warning", children: s.warning } };

export const Neutral: Story = { args: { tone: "neutral", children: s.info } };

export const DangerWithAction: Story = {
  args: {
    tone: "danger",
    children: s.danger,
    action: (
      <Button size="sm" variant="outline" onClick={() => onReconnect()}>
        {s.action}
      </Button>
    ),
  },
  play: async ({ canvasElement }) => {
    onReconnect.mockClear();
    const canvas = within(canvasElement);
    await expect(canvas.getByRole("alert")).toHaveTextContent(s.danger);
    await userEvent.click(canvas.getByRole("button", { name: s.action }));
    await expect(onReconnect).toHaveBeenCalledTimes(1);
  },
};
