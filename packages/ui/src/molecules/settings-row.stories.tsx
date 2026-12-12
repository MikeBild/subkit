import type { Meta, StoryObj } from "@storybook/react-vite";
import { Bell, Globe, Pencil } from "lucide-react";
import { expect, fn, userEvent, within } from "storybook/test";
import { Button } from "../atoms/button";
import { Input } from "../atoms/input";
import { Switch } from "../atoms/switch";
import { moleculesBSamples } from "../i18n/samples/molecules-b";
import { SettingsRow } from "./settings-row";

const s = moleculesBSamples.de.settings;
const onToggle = fn();
const switchArgs = {
  id: "notify",
  label: s.notifyLabel,
  hint: s.notifyHint,
  icon: Bell,
  children: <Switch id="notify" onCheckedChange={onToggle} />,
};

const meta = {
  title: "Molecules/SettingsRow",
  component: SettingsRow,
  args: { id: "name", label: s.nameLabel },
  decorators: [
    (Story) => (
      <div className="max-w-xl">
        <Story />
      </div>
    ),
  ],
} satisfies Meta<typeof SettingsRow>;

export default meta;
type Story = StoryObj<typeof meta>;

export const WithSwitch: Story = {
  args: switchArgs,
  play: async ({ canvasElement }) => {
    onToggle.mockClear();
    const canvas = within(canvasElement);
    await userEvent.click(canvas.getByText(s.notifyLabel));
    await expect(canvas.getByRole("switch", { name: s.notifyLabel })).toBeChecked();
    await expect(onToggle).toHaveBeenCalledWith(true);
  },
};

export const WithInput: Story = {
  args: {
    children: <Input id="name" defaultValue={s.nameValue} className="w-64" />,
  },
  play: async ({ canvasElement }) => {
    await expect(within(canvasElement).getByLabelText(s.nameLabel)).toHaveValue(s.nameValue);
  },
};

export const ValueWithAction: Story = {
  tags: ["visual"],
  args: {
    label: s.languageLabel,
    rawLabel: true,
    hint: s.languageValue,
    icon: Globe,
    children: (
      <Button variant="outline" size="sm">
        <Pencil aria-hidden />
        {s.edit}
      </Button>
    ),
    below: <p className="text-xs text-muted-foreground">{s.below}</p>,
  },
};

export const LongText: Story = {
  tags: ["visual"],
  args: {
    id: "archive",
    label: s.longLabel,
    hint: s.longHint,
    children: <Switch id="archive" defaultChecked />,
  },
};

export const Skeleton: Story = {
  tags: ["visual"],
  args: { ...switchArgs, phase: "skeleton" },
  play: async ({ canvasElement }) => {
    await expect(canvasElement.querySelector("[data-slot=settings-row]")).toHaveAttribute(
      "aria-busy",
      "true",
    );
  },
};

export const Blank: Story = { tags: ["visual"], args: { ...switchArgs, phase: "blank" } };
