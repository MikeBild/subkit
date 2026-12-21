import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, fn, userEvent, waitFor, within } from "storybook/test";
import { openSheet } from "../../shared/browser-sheet-model.ts";
import { openDrop } from "../../shared/drop-model.ts";
import { dictionary, type Locale } from "../../shared/i18n.ts";
import { INITIAL_CAPTURE } from "../../shared/quick-capture-model.ts";
import type { ShellState } from "../../shared/shell-ipc.ts";
import type { ShellActions } from "../adapter/use-shell.tsx";
import { ShellApp } from "./ShellApp.tsx";

const DROP = openDrop(
  [
    { name: "Angebot-Q4.pdf", size: 245_760 },
    { name: "Meeting-Notizen.md", size: 3_400 },
    { name: "Logo.png", size: 88_000 },
  ],
  "dock",
);

const SHEET = openSheet(
  "https://accounts.google.com/o/oauth2/v2/auth?response_type=code&client_id=subkit&state=x",
  "google-workspace",
);

function state(locale: Locale, patch: Partial<ShellState>): ShellState {
  return {
    view: "capture",
    locale,
    platform: "darwin",
    dark: false,
    messages: dictionary(locale),
    online: true,
    signedIn: true,
    capture: INITIAL_CAPTURE,
    drop: null,
    sheet: null,
    ...patch,
  };
}

interface WindowArgs {
  patch: Partial<ShellState>;
  sendNote: ShellActions["sendNote"];
  place: ShellActions["place"];
  close: ShellActions["close"];
  reopenBrowser: ShellActions["reopenBrowser"];
}

function ShellWindow({ patch, locale, ...actions }: WindowArgs & { locale: Locale }) {
  return (
    <div className="relative h-[560px]">
      <ShellApp state={state(locale, patch)} actions={actions} />
    </div>
  );
}

const meta = {
  title: "Desktop/Shell windows",
  component: ShellWindow,
  tags: ["visual"],
  args: {
    locale: "de",
    patch: {},
    sendNote: fn(async () => {}),
    place: fn(async () => {}),
    close: fn(async () => {}),
    reopenBrowser: fn(async () => {}),
  },
  render: (args, context) => (
    <ShellWindow {...args} locale={context.globals.locale === "en" ? "en" : "de"} />
  ),
} satisfies Meta<typeof ShellWindow>;

export default meta;
type Story = StoryObj<typeof meta>;

export const QuickCapture: Story = {
  play: async ({ args, canvasElement }) => {
    const canvas = within(canvasElement);
    const note = await canvas.findByRole("textbox");
    await waitFor(() => expect(note).toHaveFocus());
    await expect(canvas.getByTestId("quick-send")).toBeDisabled();
    await userEvent.type(note, "Rechnung Q4 weitergeben");
    await expect(canvas.getByTestId("quick-send")).toBeEnabled();
    await userEvent.keyboard("{Meta>}{Enter}{/Meta}");
    await expect(args.sendNote).toHaveBeenCalledWith("Rechnung Q4 weitergeben", 0);
    await userEvent.keyboard("{Escape}");
    await expect(args.close).toHaveBeenCalled();
  },
};

export const QuickCaptureOffline: Story = {
  args: { patch: { online: false } },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.type(await canvas.findByRole("textbox"), "Notiz");
    await expect(canvas.getByTestId("quick-send")).toBeEnabled();
  },
};

export const QuickCaptureQueued: Story = {
  args: { patch: { online: false, capture: { phase: "queued", itemId: null, id: 0 } } },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.type(await canvas.findByRole("textbox"), "Notiz");
    await expect(canvas.getByTestId("quick-send")).toBeDisabled();
  },
};

export const QuickCaptureUnsaved: Story = {
  args: { patch: { online: false, capture: { phase: "unsaved", itemId: null, id: 0 } } },
};

export const QuickCaptureFailed: Story = {
  args: { patch: { capture: { phase: "failed", itemId: null, id: 0 } } },
};

export const DropSheet: Story = {
  args: { patch: { view: "drop", drop: DROP } },
  play: async ({ args }) => {
    const body = within(document.body);
    await userEvent.click(await body.findByTestId("drop-choice-inbox"));
    await expect(args.place).toHaveBeenCalledWith("inbox");
  },
};

export const DropSheetOffline: Story = {
  args: { patch: { view: "drop", drop: DROP, online: false } },
};

export const BrowserSheet: Story = {
  args: {
    patch: {
      view: "sheet",
      sheet: SHEET && { ...SHEET, connectorName: "Google Workspace" },
    },
  },
  play: async ({ args, canvasElement }) => {
    await userEvent.click(within(canvasElement).getByTestId("sheet-confirm"));
    await expect(args.reopenBrowser).toHaveBeenCalled();
  },
};
