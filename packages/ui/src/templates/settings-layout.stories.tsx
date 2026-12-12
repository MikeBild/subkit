import type { Meta, StoryObj } from "@storybook/react-vite";
import { deSamples as S } from "@ui/i18n/samples";
import { Bell, BookOpen, Bot, Plug, User } from "lucide-react";
import { useState } from "react";
import { expect, userEvent, within } from "storybook/test";
import { SettingsLayout } from "./settings-layout";

const groups = [
  {
    id: "connections",
    label: "Verbindungen",
    items: [
      { id: "ai", label: "KI & Modelle", icon: <Bot /> },
      { id: "services", label: "Dienste", icon: <Plug /> },
    ],
  },
  {
    id: "you",
    label: "Du",
    items: [
      { id: "profile", label: "Profil & Darstellung", icon: <User /> },
      { id: "notifications", label: "Benachrichtigungen", icon: <Bell /> },
    ],
  },
  {
    id: "knowledge",
    label: "Wissen",
    items: [{ id: "library", label: "Bibliothek", icon: <BookOpen /> }],
  },
];

function Harness() {
  const [active, setActive] = useState("ai");
  const title =
    groups.flatMap((group) => group.items).find((item) => item.id === active)?.label ?? "";
  return (
    <SettingsLayout
      groups={groups}
      active={active}
      onSelect={setActive}
      title={title}
      description={S.explained}
    >
      <p className="text-sm text-muted-foreground">Bereich: {active}</p>
    </SettingsLayout>
  );
}

const meta = {
  title: "Templates/SettingsLayout",
  component: Harness,
} satisfies Meta<typeof Harness>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = { tags: ["visual"] };

export const SelectSection: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.click(canvas.getByRole("button", { name: "Benachrichtigungen" }));
    await expect(canvas.getByRole("heading", { level: 1 })).toHaveTextContent("Benachrichtigungen");
    await expect(canvas.getByRole("button", { name: "Benachrichtigungen" })).toHaveAttribute(
      "aria-current",
      "page",
    );
  },
};

function LinkHarness() {
  const [active, setActive] = useState("notifications");
  const linked = groups.map((group) => ({
    ...group,
    items: group.items.map((item) => ({
      ...item,
      href: `#${item.id}`,
      mark:
        item.id === "ai" ? (
          <span className="ml-auto size-1.5 rounded-full bg-warning">
            <span className="sr-only">Wartet</span>
          </span>
        ) : undefined,
    })),
  }));
  return (
    <SettingsLayout
      groups={linked}
      active={active}
      onSelect={setActive}
      footer={<a href="#all">Alle Einstellungen</a>}
    >
      <p className="text-sm text-muted-foreground">Bereich: {active}</p>
    </SettingsLayout>
  );
}

export const LinksMarksFooter: StoryObj<typeof LinkHarness> = {
  tags: ["visual"],
  render: () => <LinkHarness />,
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const nav = canvas.getByTestId("settings-nav");
    await userEvent.click(within(nav).getByRole("link", { name: "KI & Modelle Wartet" }));
    await expect(canvas.getByTestId("settings-nav-ai")).toHaveAttribute("aria-current", "page");
  },
};

export const Compact: StoryObj<typeof LinkHarness> = {
  tags: ["visual"],
  render: () => <LinkHarness />,
  globals: { viewport: { value: "phone", isRotated: false } },
};
