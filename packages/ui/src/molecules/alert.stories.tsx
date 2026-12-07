import type { Meta, StoryObj } from "@storybook/react-vite";
import { Button } from "@ui/atoms/button";
import { CircleAlert, Info } from "lucide-react";
import { expect, fn, userEvent, within } from "storybook/test";
import { moleculesASamples } from "../i18n/samples/molecules-a";
import { Alert, AlertAction, AlertDescription, AlertTitle } from "./alert";

const s = moleculesASamples.de.alert;

const meta = {
  title: "Molecules/Alert",
  component: Alert,
  args: { variant: "default" },
  argTypes: { variant: { control: "select", options: ["default", "destructive"] } },
  render: (args) => (
    <Alert {...args}>
      <Info aria-hidden />
      <AlertTitle>{s.title}</AlertTitle>
      <AlertDescription>{s.body}</AlertDescription>
    </Alert>
  ),
} satisfies Meta<typeof Alert>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = { tags: ["visual"] };

export const Destructive: Story = {
  tags: ["visual"],
  args: { variant: "destructive" },
  render: (args) => (
    <Alert {...args}>
      <CircleAlert aria-hidden />
      <AlertTitle>{s.errorTitle}</AlertTitle>
      <AlertDescription>{s.errorBody}</AlertDescription>
    </Alert>
  ),
};

export const TitleOnly: Story = {
  tags: ["visual"],
  render: (args) => (
    <Alert {...args}>
      <AlertTitle>{s.title}</AlertTitle>
    </Alert>
  ),
};

const onRenew = fn();

export const WithAction: Story = {
  render: (args) => (
    <Alert {...args}>
      <Info aria-hidden />
      <AlertTitle>{s.title}</AlertTitle>
      <AlertDescription>{s.body}</AlertDescription>
      <AlertAction>
        <Button size="sm" variant="outline" onClick={onRenew}>
          {s.action}
        </Button>
      </AlertAction>
    </Alert>
  ),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByRole("alert")).toBeInTheDocument();
    await userEvent.click(canvas.getByRole("button", { name: s.action }));
    await expect(onRenew).toHaveBeenCalled();
  },
};
