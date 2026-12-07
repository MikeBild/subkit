import type { Meta, StoryObj } from "@storybook/react-vite";
import { Copy, Link } from "lucide-react";
import { expect, fn, userEvent, within } from "storybook/test";
import { moleculesBSamples } from "../i18n/samples/molecules-b";
import {
  InputGroup,
  InputGroupAddon,
  InputGroupButton,
  InputGroupInput,
  InputGroupText,
  InputGroupTextarea,
} from "./input-group";

const s = moleculesBSamples.de.inputGroup;
const onCopy = fn();

const meta = {
  title: "Molecules/InputGroup",
  component: InputGroup,
  decorators: [
    (Story) => (
      <div className="max-w-md">
        <Story />
      </div>
    ),
  ],
} satisfies Meta<typeof InputGroup>;

export default meta;
type Story = StoryObj<typeof meta>;

export const WithPrefix: Story = {
  render: () => (
    <InputGroup>
      <InputGroupAddon>
        <Link aria-hidden />
        <InputGroupText>{s.urlPrefix}</InputGroupText>
      </InputGroupAddon>
      <InputGroupInput aria-label={s.urlLabel} defaultValue={s.urlValue} />
    </InputGroup>
  ),
};

export const AddonFocusesInput: Story = {
  render: () => (
    <InputGroup>
      <InputGroupAddon data-testid="addon">
        <InputGroupText>{s.urlPrefix}</InputGroupText>
      </InputGroupAddon>
      <InputGroupInput aria-label={s.urlLabel} />
    </InputGroup>
  ),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.click(canvas.getByTestId("addon"));
    await expect(canvas.getByRole("textbox", { name: s.urlLabel })).toHaveFocus();
  },
};

export const WithButton: Story = {
  render: () => (
    <InputGroup>
      <InputGroupInput aria-label={s.tokenLabel} placeholder={s.tokenPlaceholder} />
      <InputGroupAddon align="inline-end">
        <InputGroupButton size="icon-xs" aria-label={s.copy} onClick={() => onCopy()}>
          <Copy aria-hidden />
        </InputGroupButton>
      </InputGroupAddon>
    </InputGroup>
  ),
  play: async ({ canvasElement }) => {
    onCopy.mockClear();
    const canvas = within(canvasElement);
    await userEvent.click(canvas.getByRole("button", { name: s.copy }));
    await expect(onCopy).toHaveBeenCalledTimes(1);
  },
};

export const Textarea: Story = {
  render: () => (
    <InputGroup>
      <InputGroupTextarea aria-label={s.noteLabel} placeholder={s.notePlaceholder} />
      <InputGroupAddon align="block-end">
        <InputGroupText>{s.noteCount}</InputGroupText>
      </InputGroupAddon>
    </InputGroup>
  ),
};

export const Invalid: Story = {
  tags: ["visual"],
  render: () => (
    <div className="space-y-1">
      <InputGroup>
        <InputGroupAddon>
          <InputGroupText>{s.urlPrefix}</InputGroupText>
        </InputGroupAddon>
        <InputGroupInput
          aria-label={s.urlLabel}
          aria-invalid
          aria-describedby="url-hint"
          defaultValue="api hubspot"
        />
      </InputGroup>
      <p id="url-hint" className="text-xs text-destructive-ink">
        {s.invalidHint}
      </p>
    </div>
  ),
};

export const Disabled: Story = {
  tags: ["visual"],
  parameters: { a11y: { test: "todo" } },
  render: () => (
    <InputGroup>
      <InputGroupAddon>
        <InputGroupText>{s.urlPrefix}</InputGroupText>
      </InputGroupAddon>
      <InputGroupInput aria-label={s.urlLabel} defaultValue={s.urlValue} disabled />
    </InputGroup>
  ),
};
