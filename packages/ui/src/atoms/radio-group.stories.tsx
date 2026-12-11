import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, fn, userEvent, waitFor, within } from "storybook/test";
import { atomsSamples } from "../i18n/samples/atoms";
import { Label } from "./label";
import { RadioCard, RadioGroup, RadioGroupItem } from "./radio-group";

const s = atomsSamples.de.radio;

const meta = {
  title: "Atoms/RadioGroup",
  component: RadioGroup,
  args: { defaultValue: "manual", "aria-label": s.label, onValueChange: fn() },
  render: (args) => (
    <RadioGroup {...args}>
      {(["manual", "schedule", "webhook"] as const).map((value) => (
        <div key={value} className="flex items-center gap-2">
          <RadioGroupItem value={value} id={`trigger-${value}`} />
          <Label htmlFor={`trigger-${value}`}>{s[value]}</Label>
        </div>
      ))}
    </RadioGroup>
  ),
} satisfies Meta<typeof RadioGroup>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {};

export const Disabled: Story = { args: { disabled: true } };

export const Cards: Story = {
  render: (args) => (
    <RadioGroup {...args} className="w-80">
      <RadioCard value="manual" aria-label={s.manual}>
        <span className="font-medium">{s.manual}</span>
      </RadioCard>
      <RadioCard value="schedule" aria-label={s.schedule}>
        <span>
          <span className="block font-medium">{s.schedule}</span>
          <span className="text-muted-foreground">{s.scheduleNote}</span>
        </span>
      </RadioCard>
      <RadioCard value="webhook" aria-label={s.webhook}>
        <span>
          <span className="block font-medium">{s.webhook}</span>
          <span className="text-muted-foreground">{s.webhookNote}</span>
        </span>
      </RadioCard>
    </RadioGroup>
  ),
};

export const ArrowKeysAndSpaceSelect: Story = {
  play: async ({ args, canvasElement }) => {
    const canvas = within(canvasElement);
    const manual = canvas.getByRole("radio", { name: s.manual });
    await userEvent.click(manual);
    await userEvent.keyboard("{ArrowDown}");
    const schedule = canvas.getByRole("radio", { name: s.schedule });
    await expect(schedule).toHaveFocus();
    await userEvent.keyboard(" ");
    await waitFor(() => expect(schedule).toBeChecked());
    await expect(args.onValueChange).toHaveBeenLastCalledWith("schedule");
  },
};
