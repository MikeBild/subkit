import type { Meta, StoryObj } from "@storybook/react-vite";
import { de } from "@ui/i18n/de";
import { deSamples as S } from "@ui/i18n/samples";
import { productSamples as P } from "@ui/test/product-samples";
import { Inbox, MessageSquare, Settings } from "lucide-react";
import { useState } from "react";
import { expect, fn, userEvent, waitFor, within } from "storybook/test";
import { CommandPalette, type PaletteGroup } from "./command-palette";

const go = fn();
const ask = fn();
const report = fn();

const groups: PaletteGroup[] = [
  {
    id: "pages",
    label: "Seiten",
    items: [
      { id: "chat", label: "Chat", sub: "Seite", icon: MessageSquare, onSelect: () => go("chat") },
      { id: "inbox", label: "Eingang", sub: "Seite", icon: Inbox, onSelect: () => go("inbox") },
      {
        id: "settings",
        label: "Einstellungen",
        sub: "Seite",
        icon: Settings,
        onSelect: () => go("settings"),
      },
    ],
  },
  {
    id: "flows",
    label: P.flows,
    items: [
      {
        id: "invoices",
        label: "Rechnungen ablegen",
        sub: "Finanzen",
        kind: "drive",
        onSelect: () => go("invoices"),
      },
      {
        id: "issues",
        label: "Offene Issues",
        sub: "Entwicklung",
        kind: "github",
        onSelect: () => go("issues"),
      },
    ],
  },
  {
    id: "settings",
    label: "Einstellungen",
    items: [
      { id: "ai", label: "KI & Modelle", sub: "Einstellung", kind: "ai", onSelect: () => go("ai") },
    ],
  },
];

const recent: PaletteGroup[] = [
  { id: "recent", label: S.recent, items: groups[1]?.items ?? [] },
  { id: "pages", label: "Seiten", items: groups[0]?.items ?? [] },
];

function Harness({ initialQuery = "" }: { initialQuery?: string }) {
  const [open, setOpen] = useState(true);
  const [query, setQuery] = useState(initialQuery);
  return (
    <>
      <button type="button" onClick={() => setOpen(true)}>
        Suchen
      </button>
      <CommandPalette
        open={open}
        onOpenChange={setOpen}
        query={query}
        onQueryChange={setQuery}
        groups={groups}
        recent={recent}
        onAsk={ask}
        onReport={report}
      />
    </>
  );
}

const meta = {
  title: "Organisms/CommandPalette",
  component: Harness,
} satisfies Meta<typeof Harness>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Recent: Story = {
  tags: ["visual"],
  play: async ({ canvasElement }) => {
    const body = within(canvasElement.ownerDocument.body);
    await expect(await body.findByRole("group", { name: S.recent })).toBeInTheDocument();
  },
};

export const ChatFirst: Story = {
  tags: ["visual"],
  args: { initialQuery: "rechnung" },
  play: async ({ canvasElement }) => {
    const body = within(canvasElement.ownerDocument.body);
    const options = await body.findAllByRole("option");
    await expect(options[0]).toHaveTextContent(de.palette.ask("rechnung"));
    await expect(options[1]).toHaveTextContent(de.report.label);
    await expect(options[2]).toHaveTextContent("Rechnungen ablegen");
    await userEvent.keyboard("{Enter}");
    await expect(ask).toHaveBeenCalledWith("rechnung");
  },
};

export const KeyboardSelect: Story = {
  play: async ({ canvasElement }) => {
    const body = within(canvasElement.ownerDocument.body);
    const input = await body.findByRole("combobox");
    await userEvent.type(input, "issues");
    await userEvent.keyboard("{ArrowDown}{ArrowDown}{Enter}");
    await expect(go).toHaveBeenCalledWith("issues");
  },
};

export const EscapeCloses: Story = {
  play: async ({ canvasElement }) => {
    const body = within(canvasElement.ownerDocument.body);
    await body.findByRole("dialog");
    await userEvent.keyboard("{Escape}");
    await waitFor(() => expect(body.queryByRole("dialog")).toBeNull());
  },
};

export const ReportProblemSecond: Story = {
  tags: ["visual"],
  args: { initialQuery: "Gmail" },
  play: async ({ canvasElement }) => {
    const body = within(canvasElement.ownerDocument.body);
    const options = await body.findAllByRole("option");
    await expect(options[0]).toHaveTextContent(de.palette.ask("Gmail"));
    await expect(options[1]).toHaveTextContent(de.report.label);
    await userEvent.keyboard("{ArrowDown}{Enter}");
    await expect(report).toHaveBeenCalledWith("Gmail");
  },
};
