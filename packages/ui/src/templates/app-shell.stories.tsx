import type { Meta, StoryObj } from "@storybook/react-vite";
import { de } from "@ui/i18n/de";
import { deSamples as S } from "@ui/i18n/samples";
import { ChatDock } from "@ui/molecules/chat-dock";
import { IconButton } from "@ui/molecules/icon-button";
import { AccountMenu } from "@ui/organisms/account-menu";
import { WorkspaceSwitcher } from "@ui/organisms/workspace-switcher";
import { productSamples as P } from "@ui/test/product-samples";
import { Bot, FileClock, Inbox, KeyRound, MessageSquare, Settings, Shuffle } from "lucide-react";
import { useState } from "react";
import { expect, fn, userEvent, within } from "storybook/test";
import { AppRail, AppShell } from "./app-shell";

const onSearch = fn();

function Harness({ withDock = true }: { withDock?: boolean }) {
  const [page, setPage] = useState("inbox");
  return (
    <div className="h-[36rem] overflow-hidden border">
      <AppShell
        onSearch={onSearch}
        context={<span className="font-semibold">Eingang</span>}
        rail={
          <AppRail
            active={page}
            onNavigate={setPage}
            top={
              <WorkspaceSwitcher
                workspaces={[{ id: "acme", name: "Acme GmbH" }]}
                current="acme"
                onSelect={fn()}
              />
            }
            items={[
              { id: "chat", label: "Chat", icon: <MessageSquare />, shortcut: "⌘1" },
              { id: "inbox", label: "Eingang", icon: <Inbox />, badge: 4, shortcut: "⌘2" },
              { id: "flows", label: P.flows, icon: <Shuffle />, shortcut: "⌘3" },
              { id: "agents", label: "Agenten", icon: <Bot />, shortcut: "⌘4" },
              { id: "vault", label: "Tresor", icon: <KeyRound />, quiet: true },
              { id: "audit", label: "Audit", icon: <FileClock />, quiet: true },
            ]}
          />
        }
        settings={
          <IconButton label="Einstellungen" data-testid="settings">
            <Settings />
          </IconButton>
        }
        account={
          <AccountMenu
            name="Sebastian Berg"
            online
            lang="auto"
            onLangChange={fn()}
            theme="light"
            onThemeChange={fn()}
            onPause={fn()}
            onResume={fn()}
            onProfile={fn()}
            onHelp={fn()}
            onReleaseNotes={fn()}
            onReport={fn()}
            onSignOut={fn()}
          />
        }
        dock={withDock ? <ChatDock placeholder={S.dockPlaceholder} onSubmit={fn()} /> : undefined}
      >
        <p className="p-6 text-sm text-muted-foreground">Inhalt der Seite: {page}</p>
      </AppShell>
    </div>
  );
}

const meta = {
  title: "Templates/AppShell",
  component: Harness,
} satisfies Meta<typeof Harness>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = { tags: ["visual"] };
export const WithoutDock: Story = { args: { withDock: false } };
export const Phone: Story = {
  tags: ["visual"],
  globals: { viewport: { value: "phone", isRotated: false } },
};

export const Navigate: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const nav = canvas.getByRole("navigation", { name: "Hauptnavigation" });
    await userEvent.click(within(nav).getByRole("button", { name: /Agenten/ }));
    await expect(within(nav).getByRole("button", { name: /Agenten/ })).toHaveAttribute(
      "aria-current",
      "page",
    );
    await expect(canvas.getByText("Inhalt der Seite: agents")).toBeVisible();
    await userEvent.click(canvas.getByRole("button", { name: de.shell.searchLabel }));
    await expect(onSearch).toHaveBeenCalled();
  },
};
