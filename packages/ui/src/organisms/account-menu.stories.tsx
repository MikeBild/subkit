import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, fn, userEvent, waitFor, within } from "storybook/test";
import { AccountMenu } from "./account-menu";

const meta = {
  title: "Organisms/AccountMenu",
  component: AccountMenu,
  args: {
    name: "Sebastian Berg",
    email: "sebastian@beispiel.de",
    role: "Admin",
    online: true,
    lang: "auto",
    onLangChange: fn(),
    theme: "system",
    onThemeChange: fn(),
    onPause: fn(),
    onResume: fn(),
    onProfile: fn(),
    onHelp: fn(),
    onReleaseNotes: fn(),
    onReport: fn(),
    onInstall: fn(),
    onSignOut: fn(),
  },
} satisfies Meta<typeof AccountMenu>;

export default meta;
type Story = StoryObj<typeof meta>;

const openMenu = async (canvasElement: HTMLElement) => {
  await userEvent.click(
    within(canvasElement).getByRole("button", { name: "Konto: Sebastian Berg" }),
  );
  const body = within(canvasElement.ownerDocument.body);
  const menu = await body.findByRole("dialog", { name: "Konto" });
  await waitFor(() => expect(menu).toBeVisible());
  return { body, menu: within(menu) };
};

export const Closed: Story = { tags: ["visual"] };

export const Open: Story = {
  tags: ["visual"],
  play: async ({ canvasElement }) => {
    const { menu } = await openMenu(canvasElement);
    await expect(menu.getByRole("status")).toHaveTextContent("Verbunden");
    await expect(menu.getByRole("radio", { name: "Automatisch" })).toBeChecked();
    await expect(menu.getByRole("button", { name: "Problem melden" })).toBeVisible();
  },
};

export const EscapeReturnsFocus: Story = {
  play: async ({ canvasElement }) => {
    const trigger = within(canvasElement).getByRole("button", { name: "Konto: Sebastian Berg" });
    const { body } = await openMenu(canvasElement);
    await userEvent.keyboard("{Escape}");
    await waitFor(() => expect(body.queryByRole("dialog")).toBeNull());
    await expect(trigger).toHaveFocus();
  },
};

export const ChooseLanguageAndTheme: Story = {
  play: async ({ args, canvasElement }) => {
    const { menu } = await openMenu(canvasElement);
    await userEvent.click(menu.getByRole("radio", { name: "Englisch" }));
    await expect(args.onLangChange).toHaveBeenCalledWith("en");
    await userEvent.click(menu.getByRole("radio", { name: "Dunkel" }));
    await expect(args.onThemeChange).toHaveBeenCalledWith("dark");
  },
};

export const PauseForAnHour: Story = {
  play: async ({ args, canvasElement }) => {
    const { body, menu } = await openMenu(canvasElement);
    await userEvent.click(menu.getByRole("button", { name: "1 Stunde" }));
    await expect(args.onPause).toHaveBeenCalledWith("hour");
    await waitFor(() => expect(body.queryByRole("dialog")).toBeNull());
  },
};

export const Paused: Story = {
  args: { pausedLabel: "bis 22:25", online: false },
  play: async ({ args, canvasElement }) => {
    const { body, menu } = await openMenu(canvasElement);
    await expect(menu.getByRole("status")).toHaveTextContent("Getrennt");
    await userEvent.click(menu.getByRole("button", { name: /Fortsetzen/ }));
    await expect(args.onResume).toHaveBeenCalled();
    await waitFor(() => expect(body.queryByRole("dialog")).toBeNull());
  },
};

export const SignOut: Story = {
  play: async ({ args, canvasElement }) => {
    const { menu } = await openMenu(canvasElement);
    await userEvent.click(menu.getByRole("button", { name: "Abmelden" }));
    await expect(args.onSignOut).toHaveBeenCalled();
  },
};

export const SigningOut: Story = { args: { signingOut: true }, tags: ["visual"] };
