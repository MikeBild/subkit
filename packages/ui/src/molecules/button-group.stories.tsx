import type { Meta, StoryObj } from "@storybook/react-vite";
import { Button } from "@ui/atoms/button";
import { Input } from "@ui/atoms/input";
import { ChevronLeft, ChevronRight, Copy } from "lucide-react";
import { expect, fn, userEvent, within } from "storybook/test";
import { moleculesASamples } from "../i18n/samples/molecules-a";
import { ButtonGroup, ButtonGroupSeparator, ButtonGroupText } from "./button-group";

const s = moleculesASamples.de.group;
const onCopy = fn();

const meta = {
  title: "Molecules/ButtonGroup",
  component: ButtonGroup,
  args: { orientation: "horizontal" },
  argTypes: { orientation: { control: "inline-radio", options: ["horizontal", "vertical"] } },
  render: (args) => (
    <ButtonGroup {...args} aria-label={s.test}>
      <Button variant="outline">{s.test}</Button>
      <Button variant="outline">{s.live}</Button>
    </ButtonGroup>
  ),
} satisfies Meta<typeof ButtonGroup>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Horizontal: Story = { tags: ["visual"] };

export const Vertical: Story = { tags: ["visual"], args: { orientation: "vertical" } };

export const Pager: Story = {
  tags: ["visual"],
  render: (args) => (
    <ButtonGroup {...args}>
      <Button variant="outline" size="icon" aria-label={s.previous}>
        <ChevronLeft aria-hidden />
      </Button>
      <ButtonGroupSeparator />
      <Button variant="outline" size="icon" aria-label={s.next}>
        <ChevronRight aria-hidden />
      </Button>
    </ButtonGroup>
  ),
};

export const WithInputAndText: Story = {
  render: (args) => (
    <ButtonGroup {...args} className="w-96">
      <ButtonGroupText>{s.prefix}</ButtonGroupText>
      <Input aria-label={s.url} defaultValue={s.url} readOnly />
      <Button variant="outline" onClick={onCopy}>
        <Copy aria-hidden />
        {s.copy}
      </Button>
    </ButtonGroup>
  ),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByRole("group")).toBeInTheDocument();
    await userEvent.click(canvas.getByRole("button", { name: s.copy }));
    await expect(onCopy).toHaveBeenCalled();
  },
};
