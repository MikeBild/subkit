import type { Meta, StoryObj } from "@storybook/react-vite";
import { Badge } from "@ui/atoms/badge";
import { Button } from "@ui/atoms/button";
import { expect, fn, userEvent, within } from "storybook/test";
import { moleculesASamples } from "../i18n/samples/molecules-a";
import {
  Card,
  CardAction,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from "./card";

const s = moleculesASamples.de.card;
const onOpen = fn();
const onAllow = fn();

const meta = {
  title: "Molecules/Card",
  component: Card,
  args: { size: "default", tone: "default" },
  argTypes: {
    size: { control: "inline-radio", options: ["default", "sm"] },
    tone: { control: "inline-radio", options: ["default", "question"] },
  },
  decorators: [(Story) => <div className="max-w-md">{Story()}</div>],
  render: (args) => (
    <Card {...args}>
      <CardHeader>
        <CardTitle>{s.title}</CardTitle>
        <CardDescription>{s.description}</CardDescription>
        <CardAction>
          <Badge variant="secondary">{moleculesASamples.de.env.prod}</Badge>
        </CardAction>
      </CardHeader>
      <CardContent>{s.body}</CardContent>
      <CardFooter>
        <Button size="sm" variant="outline" onClick={onOpen}>
          {s.open}
        </Button>
      </CardFooter>
    </Card>
  ),
} satisfies Meta<typeof Card>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {
  play: async ({ canvasElement }) => {
    await userEvent.click(within(canvasElement).getByRole("button", { name: s.open }));
    await expect(onOpen).toHaveBeenCalled();
  },
};

export const Small: Story = { tags: ["visual"], args: { size: "sm" } };

export const Question: Story = {
  args: { tone: "question" },
  parameters: { a11y: { test: "todo" } },
  render: (args) => (
    <Card {...args}>
      <CardHeader>
        <CardTitle>{s.questionTitle}</CardTitle>
        <CardDescription>{s.questionBody}</CardDescription>
      </CardHeader>
      <CardFooter className="gap-2">
        <Button size="sm" onClick={onAllow}>
          {s.allow}
        </Button>
        <Button size="sm" variant="outline">
          {s.deny}
        </Button>
      </CardFooter>
    </Card>
  ),
  play: async ({ canvasElement }) => {
    await userEvent.click(within(canvasElement).getByRole("button", { name: s.allow }));
    await expect(onAllow).toHaveBeenCalled();
  },
};

export const LongTitle: Story = {
  tags: ["visual"],
  render: (args) => (
    <Card {...args}>
      <CardHeader>
        <CardTitle>{s.longTitle}</CardTitle>
        <CardDescription>{s.description}</CardDescription>
      </CardHeader>
    </Card>
  ),
};
