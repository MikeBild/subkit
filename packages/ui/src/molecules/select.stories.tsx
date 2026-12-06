import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, fn, userEvent, waitFor, within } from "storybook/test";
import { moleculesBSamples } from "../i18n/samples/molecules-b";
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectLabel,
  SelectSeparator,
  SelectTrigger,
  SelectValue,
} from "./select";

const s = moleculesBSamples.de.select;
const crm = s.options.slice(0, 2);
const finance = s.options.slice(2);

const meta = {
  title: "Molecules/Select",
  component: Select,
  args: { onValueChange: fn(), onOpenChange: fn() },
  decorators: [
    (Story) => (
      <div className="max-w-xs">
        <Story />
      </div>
    ),
  ],
  render: (args) => (
    <Select {...args}>
      <SelectTrigger aria-label={s.label}>
        <SelectValue placeholder={s.placeholder} />
      </SelectTrigger>
      <SelectContent>
        {s.options.map((option) => (
          <SelectItem key={option.value} value={option.value}>
            {option.label}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  ),
} satisfies Meta<typeof Select>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Placeholder: Story = {};

export const WithValue: Story = { args: { defaultValue: "lexoffice" }, tags: ["visual"] };

export const Disabled: Story = {
  args: { disabled: true, defaultValue: "hubspot" },
  tags: ["visual"],
};

export const Invalid: Story = {
  tags: ["visual"],
  render: (args) => (
    <Select {...args}>
      <SelectTrigger aria-label={s.label} aria-invalid>
        <SelectValue placeholder={s.placeholder} />
      </SelectTrigger>
      <SelectContent>
        {s.options.map((option) => (
          <SelectItem key={option.value} value={option.value}>
            {option.label}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  ),
};

export const GroupedWithDescriptions: Story = {
  args: { defaultOpen: true, defaultValue: "stripe" },
  tags: ["visual"],
  parameters: { a11y: { test: "todo" } },
  render: (args) => (
    <Select {...args}>
      <SelectTrigger aria-label={s.label}>
        <SelectValue placeholder={s.placeholder} />
      </SelectTrigger>
      <SelectContent>
        <SelectGroup>
          <SelectLabel>{s.groupCrm}</SelectLabel>
          {crm.map((option) => (
            <SelectItem key={option.value} value={option.value} description={option.description}>
              {option.label}
            </SelectItem>
          ))}
        </SelectGroup>
        <SelectSeparator />
        <SelectGroup>
          <SelectLabel>{s.groupFinance}</SelectLabel>
          {finance.map((option, index) => (
            <SelectItem
              key={option.value}
              value={option.value}
              description={option.description}
              {...(index === 0 ? { suffix: s.disabledSuffix, disabled: true } : {})}
            >
              {option.label}
            </SelectItem>
          ))}
        </SelectGroup>
      </SelectContent>
    </Select>
  ),
};

export const ChooseOption: Story = {
  play: async ({ args, canvasElement }) => {
    const canvas = within(canvasElement);
    const body = within(canvasElement.ownerDocument.body);
    const trigger = canvas.getByRole("combobox", { name: s.label });
    await userEvent.click(trigger);
    await userEvent.click(await body.findByRole("option", { name: "Stripe" }));
    await expect(args.onValueChange).toHaveBeenCalledWith("stripe");
    await waitFor(() => expect(body.queryByRole("listbox")).toBeNull());
    await expect(trigger).toHaveTextContent("Stripe");
  },
};

export const EscapeCloses: Story = {
  play: async ({ args, canvasElement }) => {
    const canvas = within(canvasElement);
    const body = within(canvasElement.ownerDocument.body);
    const trigger = canvas.getByRole("combobox", { name: s.label });
    await userEvent.click(trigger);
    await body.findByRole("listbox");
    await userEvent.keyboard("{Escape}");
    await waitFor(() => expect(body.queryByRole("listbox")).toBeNull());
    await expect(trigger).toHaveFocus();
    await expect(args.onValueChange).not.toHaveBeenCalled();
  },
};

export const KeyboardChoose: Story = {
  play: async ({ args, canvasElement }) => {
    const trigger = within(canvasElement).getByRole("combobox", { name: s.label });
    trigger.focus();
    await userEvent.keyboard("{Enter}");
    await within(canvasElement.ownerDocument.body).findByRole("listbox");
    await userEvent.keyboard("{ArrowDown}{Enter}");
    await expect(args.onValueChange).toHaveBeenCalledTimes(1);
    await waitFor(() => expect(trigger).toHaveFocus());
  },
};
