import type { Meta, StoryObj } from "@storybook/react-vite";
import { de } from "@ui/i18n/de";
import { deSamples as S } from "@ui/i18n/samples";
import { expect, fn, userEvent, within } from "storybook/test";
import { ChatDock } from "./chat-dock";

const meta = {
  title: "Molecules/ChatDock",
  component: ChatDock,
  args: { placeholder: S.dockPlaceholder, onSubmit: fn() },
} satisfies Meta<typeof ChatDock>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Empty: Story = {
  tags: ["visual"],
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByRole("button", { name: "Senden" })).toBeDisabled();
  },
};

export const WithContext: Story = {
  tags: ["visual"],
  args: { context: "Rechnungen ablegen", onClearContext: fn() },
  play: async ({ args, canvasElement }) => {
    const canvas = within(canvasElement);
    const field = canvas.getByRole("textbox", { name: "Nachricht" });
    await expect(field).toHaveAttribute("placeholder", de.dock.placeholder("Rechnungen ablegen"));
    await userEvent.click(canvas.getByRole("button", { name: "Kontext entfernen" }));
    await expect(args.onClearContext).toHaveBeenCalled();
  },
};

export const SubmitWithEnter: Story = {
  args: { context: "Wochenbericht" },
  play: async ({ args, canvasElement }) => {
    const field = within(canvasElement).getByRole("textbox", { name: "Nachricht" });
    await userEvent.type(field, "Bitte freitags statt montags{Enter}");
    await expect(args.onSubmit).toHaveBeenCalledWith(
      "Bitte freitags statt montags",
      "Wochenbericht",
    );
    await expect(field).toHaveValue("");
  },
};
