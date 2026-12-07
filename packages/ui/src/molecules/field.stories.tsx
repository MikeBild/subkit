import type { Meta, StoryObj } from "@storybook/react-vite";
import { Checkbox } from "@ui/atoms/checkbox";
import { Input } from "@ui/atoms/input";
import { expect, userEvent, within } from "storybook/test";
import { moleculesASamples } from "../i18n/samples/molecules-a";
import {
  Field,
  FieldContent,
  FieldDescription,
  FieldError,
  FieldGroup,
  FieldLabel,
  FieldLegend,
  FieldSeparator,
  FieldSet,
} from "./field";

const s = moleculesASamples.de.field;

const meta = {
  title: "Molecules/Field",
  component: Field,
  args: { orientation: "vertical" },
  argTypes: {
    orientation: { control: "inline-radio", options: ["vertical", "horizontal", "responsive"] },
  },
  decorators: [(Story) => <div className="max-w-md">{Story()}</div>],
  render: (args) => (
    <Field {...args}>
      <FieldLabel htmlFor="field-name">{s.name}</FieldLabel>
      <Input id="field-name" placeholder={s.namePlaceholder} />
      <FieldDescription>{s.nameHint}</FieldDescription>
    </Field>
  ),
} satisfies Meta<typeof Field>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {
  play: async ({ canvasElement }) => {
    const input = within(canvasElement).getByLabelText(s.name);
    await userEvent.type(input, "HubSpot");
    await expect(input).toHaveValue("HubSpot");
  },
};

export const Invalid: Story = {
  render: (args) => (
    <Field {...args} data-invalid="true">
      <FieldLabel htmlFor="field-url">{s.url}</FieldLabel>
      <Input id="field-url" aria-invalid defaultValue="hubspot" />
      <FieldError errors={[{ message: s.urlError }, { message: s.urlError }]} />
    </Field>
  ),
  play: async ({ canvasElement }) => {
    await expect(within(canvasElement).getByRole("alert")).toHaveTextContent(s.urlError);
  },
};

export const Horizontal: Story = {
  args: { orientation: "horizontal" },
  render: (args) => (
    <Field {...args}>
      <Checkbox id="field-notify" />
      <FieldContent>
        <FieldLabel htmlFor="field-notify">{s.notify}</FieldLabel>
        <FieldDescription>{s.notifyHint}</FieldDescription>
      </FieldContent>
    </Field>
  ),
  play: async ({ canvasElement }) => {
    const box = within(canvasElement).getByRole("checkbox", { name: s.notify });
    await userEvent.click(box);
    await expect(box).toBeChecked();
  },
};

export const Disabled: Story = {
  tags: ["visual"],
  render: (args) => (
    <Field {...args} data-disabled="true">
      <FieldLabel htmlFor="field-off">{s.name}</FieldLabel>
      <Input id="field-off" disabled defaultValue="HubSpot Sales" />
    </Field>
  ),
};

export const FullSet: Story = {
  tags: ["visual"],
  render: () => (
    <FieldSet>
      <FieldLegend>{s.legend}</FieldLegend>
      <FieldGroup>
        <Field>
          <FieldLabel htmlFor="set-name">{s.name}</FieldLabel>
          <Input id="set-name" placeholder={s.namePlaceholder} />
        </Field>
        <FieldSeparator>{s.or}</FieldSeparator>
        <Field>
          <FieldLabel htmlFor="set-url">{s.url}</FieldLabel>
          <Input id="set-url" placeholder="https://api.hubspot.com" />
        </Field>
      </FieldGroup>
    </FieldSet>
  ),
};
