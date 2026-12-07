import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, fn, userEvent, waitFor, within } from "storybook/test";
import { WorkspaceSwitcher } from "./workspace-switcher";

const meta = {
  title: "Organisms/WorkspaceSwitcher",
  component: WorkspaceSwitcher,
  args: {
    modal: false,
    current: "acme",
    onSelect: fn(),
    workspaces: [
      { id: "acme", name: "Acme GmbH", meta: "Admin" },
      { id: "home", name: "Privat", meta: "Inhaber", own: true, color: "bg-success-ink" },
    ],
    actions: [
      { id: "manage", label: "Verwalten", onSelect: fn() },
      { id: "install", label: "Installieren", onSelect: fn() },
    ],
  },
} satisfies Meta<typeof WorkspaceSwitcher>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Compact: Story = { tags: ["visual"] };
export const WithName: Story = { args: { compact: false } };

export const OpenMenu: Story = {
  tags: ["visual"],
  play: async ({ canvasElement }) => {
    await userEvent.click(
      within(canvasElement).getByRole("button", { name: "Arbeitsbereich: Acme GmbH. Wechseln" }),
    );
    const body = within(canvasElement.ownerDocument.body);
    const own = await body.findByText("Eigener");
    await waitFor(() => expect(own).toBeVisible());
    await expect(body.getByRole("menuitemradio", { name: /Acme GmbH/ })).toHaveAttribute(
      "aria-checked",
      "true",
    );
  },
};

export const Switch: Story = {
  play: async ({ args, canvasElement }) => {
    const trigger = within(canvasElement).getByRole("button", {
      name: "Arbeitsbereich: Acme GmbH. Wechseln",
    });
    await userEvent.click(trigger);
    const body = within(canvasElement.ownerDocument.body);
    await userEvent.click(await body.findByRole("menuitemradio", { name: /Privat/ }));
    await expect(args.onSelect).toHaveBeenCalledWith("home");
    await waitFor(() => expect(trigger).toHaveFocus());
  },
};

export const Manage: Story = {
  play: async ({ args, canvasElement }) => {
    await userEvent.click(
      within(canvasElement).getByRole("button", { name: "Arbeitsbereich: Acme GmbH. Wechseln" }),
    );
    const body = within(canvasElement.ownerDocument.body);
    await userEvent.click(await body.findByRole("menuitem", { name: "Verwalten" }));
    await expect(args.actions?.[0]?.onSelect).toHaveBeenCalled();
  },
};

export const Switching: Story = { args: { pending: "home", open: true } };
export const Loading: Story = { args: { loading: true, open: true } };
export const Failed: Story = { args: { failed: true, open: true } };
