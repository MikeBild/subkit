import type { Meta, StoryObj } from "@storybook/react-vite";
import { Button } from "@ui/atoms/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuShortcut,
  DropdownMenuTrigger,
} from "@ui/molecules/dropdown-menu";
import { expect, within } from "storybook/test";
import { t } from "../../shared/i18n.ts";
import { shortcutLabel } from "../../shared/quick-capture-model.ts";
import { type TrayModel, trayMenu, trayTitle } from "../../shared/tray-model.ts";

function TrayMenu(model: TrayModel) {
  const names = { ctrl: t(model.locale, "key.ctrl"), space: t(model.locale, "key.space") };
  return (
    <div className="h-[420px]">
      <DropdownMenu open modal={false}>
        <DropdownMenuTrigger asChild>
          <Button variant="ghost" size="sm" data-testid="tray-icon">
            SubKit {trayTitle(model)}
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="start" className="min-w-72" data-testid="tray-menu">
          {trayMenu(model).map((item, index) =>
            item.kind === "separator" ? (
              <DropdownMenuSeparator key={`separator-${index}`} />
            ) : item.kind === "info" ? (
              <DropdownMenuItem key="waiting" disabled data-testid="tray-waiting">
                {item.label}
              </DropdownMenuItem>
            ) : (
              <DropdownMenuItem
                key={item.action}
                disabled={!item.enabled}
                data-testid={`tray-${item.action}`}
                className="flex-col items-start gap-0"
              >
                <span className="flex w-full items-center">
                  {item.label}
                  {item.accelerator ? (
                    <DropdownMenuShortcut>
                      {shortcutLabel(item.accelerator, "darwin", names)}
                    </DropdownMenuShortcut>
                  ) : null}
                </span>
                {item.sublabel ? (
                  <span className="text-xs text-muted-foreground">{item.sublabel}</span>
                ) : null}
              </DropdownMenuItem>
            ),
          )}
        </DropdownMenuContent>
      </DropdownMenu>
    </div>
  );
}

const meta = {
  title: "Desktop/Tray menu",
  component: TrayMenu,
  tags: ["visual"],
  args: {
    locale: "de",
    count: 3,
    connection: "online",
    mute: null,
    quickCapture: "Alt+Space",
    waiting: 0,
  },
  render: (args, context) => (
    <TrayMenu {...args} locale={context.globals.locale === "en" ? "en" : "de"} />
  ),
} satisfies Meta<typeof TrayMenu>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Online: Story = {
  play: async () => {
    const menu = within(await within(document.body).findByTestId("tray-menu"));
    const items = menu.getAllByRole("menuitem").map((item) => item.dataset.testid);
    await expect(items).toEqual([
      "tray-open",
      "tray-inbox",
      "tray-quickCapture",
      "tray-reportProblem",
      "tray-pause",
      "tray-settings",
      "tray-quit",
    ]);
    await expect(menu.queryByText(/Live|Skill|Update/i)).toBeNull();
  },
};

export const Offline: Story = {
  args: { connection: "offline" },
  play: async () => {
    const menu = within(await within(document.body).findByTestId("tray-menu"));
    await expect(menu.getByTestId("tray-inbox")).toHaveAttribute("aria-disabled", "true");
    await expect(menu.getByTestId("tray-reportProblem")).not.toHaveAttribute("aria-disabled");
  },
};

export const OfflineWithWaitingNote: Story = {
  args: { connection: "offline", waiting: 1 },
  play: async () => {
    const menu = within(await within(document.body).findByTestId("tray-menu"));
    await expect(menu.getByTestId("tray-quickCapture")).not.toHaveAttribute("aria-disabled");
    await expect(menu.getByTestId("tray-waiting")).toHaveAttribute("aria-disabled", "true");
  },
};

export const SignedOut: Story = {
  args: { connection: "signed-out", count: 0, quickCapture: null },
};

export const Paused: Story = {
  args: { mute: { reason: "paused", until: new Date(2026, 11, 5, 15, 30) } },
};
