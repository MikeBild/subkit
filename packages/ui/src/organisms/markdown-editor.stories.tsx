import type { Meta, StoryObj } from "@storybook/react-vite";
import { de } from "@ui/i18n/de";
import { deSamples as S } from "@ui/i18n/samples";
import { BookOpen, FileText } from "lucide-react";
import { useState } from "react";
import { expect, fn, userEvent, waitFor, within } from "storybook/test";
import { MarkdownEditor } from "./markdown-editor";

const refs = {
  groups: [
    { prefix: "note", label: "Notizen", icon: BookOpen, names: ["tone", "Kunden duzen"] },
    { prefix: "file", label: "Dateien", icon: FileText, names: ["preise.pdf"] },
  ],
  search: "Verweis suchen",
  hint: S.refHint,
};

const SAMPLE = "# Ton\n\nKurz beschrieben, was das ist.\n\n## Wann\n\n- **Immer** mit Quelle";

function Controlled(props: Partial<Parameters<typeof MarkdownEditor>[0]>) {
  const [value, setValue] = useState(props.value ?? SAMPLE);
  return (
    <MarkdownEditor
      id="body"
      {...props}
      value={value}
      onChange={(next) => {
        setValue(next);
        props.onChange?.(next);
      }}
    />
  );
}

const meta = {
  title: "Organisms/MarkdownEditor",
  component: MarkdownEditor,
  args: { id: "body", value: SAMPLE, onChange: fn(), refs, minHeight: 160 },
  render: (args) => <Controlled {...args} />,
} satisfies Meta<typeof MarkdownEditor>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Split: Story = { tags: ["visual"] };
export const Write: Story = { args: { defaultMode: "write" } };
export const Preview: Story = { tags: ["visual"], args: { defaultMode: "preview" } };
export const Empty: Story = { args: { value: "", defaultMode: "split" } };
export const Invalid: Story = { args: { invalid: true, value: "" } };
export const WithSave: Story = { args: { onSave: fn() } };

export const TypedAtPicksOneReference: Story = {
  args: { value: "Siehe ", defaultMode: "write" },
  play: async ({ args, canvasElement }) => {
    const canvas = within(canvasElement);
    const area = canvas.getByRole("textbox", { name: "Text in Markdown" });
    await userEvent.click(area);
    await userEvent.keyboard("{End}@");
    const body = within(canvasElement.ownerDocument.body);
    const option = await body.findByRole("button", { name: /tone/ });
    await userEvent.click(option);
    await waitFor(() => expect(args.onChange).toHaveBeenLastCalledWith("Siehe @note:tone"));
  },
};

export const ToolbarReferenceOpensPicker: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.click(canvas.getByRole("button", { name: de.md.editor.ref }));
    const body = within(canvasElement.ownerDocument.body);
    await expect(await body.findByRole("textbox", { name: "Verweis suchen" })).toHaveFocus();
    await userEvent.keyboard("{Escape}");
    await waitFor(() => expect(body.queryByRole("textbox", { name: "Verweis suchen" })).toBeNull());
  },
};

export const SplitInNarrowContainer: Story = {
  render: (args) => (
    <div className="w-80">
      <Controlled {...args} />
    </div>
  ),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.click(canvas.getByRole("button", { name: "Geteilt" }));
    const preview = canvas.getByRole("region", { name: "Vorschau" });
    await expect(preview).toBeVisible();
    await expect(canvas.getByRole("textbox", { name: "Text in Markdown" })).toBeVisible();
  },
};

export const LabelFocusesEditor: Story = {
  render: (args) => (
    <div className="flex flex-col gap-2">
      <label htmlFor="body" className="text-sm font-medium">
        Inhalt
      </label>
      <Controlled {...args} />
    </div>
  ),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.click(canvas.getByText("Inhalt"));
    await expect(canvasElement.ownerDocument.getElementById("body")).toHaveFocus();
  },
};

export const BoldShortcut: Story = {
  args: { value: "wort", defaultMode: "write" },
  play: async ({ args, canvasElement }) => {
    const area = canvasElement.ownerDocument.getElementById("body");
    if (!(area instanceof HTMLTextAreaElement)) throw new Error("editor missing");
    area.focus();
    area.setSelectionRange(0, 4);
    await userEvent.click(within(canvasElement).getByRole("button", { name: "Fett" }));
    await waitFor(() => expect(args.onChange).toHaveBeenLastCalledWith("**wort**"));
  },
};

export const TypingUpdatesPreview: Story = {
  args: { value: "", defaultMode: "split" },
  play: async ({ args, canvasElement }) => {
    const canvas = within(canvasElement);
    const area = canvas.getByRole("textbox", { name: "Text in Markdown" });
    await userEvent.click(area);
    await userEvent.keyboard("## Regel");
    const preview = canvas.getByRole("region", { name: "Vorschau" });
    await waitFor(() =>
      expect(within(preview).getByRole("heading", { name: "Regel" })).toBeVisible(),
    );
    await expect(args.onChange).toHaveBeenLastCalledWith("## Regel");
    await expect(canvas.getByText(/1 Wort/)).toBeVisible();
  },
};

export const ModesAreEditSplitPreview: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    for (const mode of ["Bearbeiten", "Geteilt", "Vorschau"])
      await expect(canvas.getByRole("button", { name: mode })).toBeVisible();
    await userEvent.click(canvas.getByRole("button", { name: "Bearbeiten" }));
    await expect(canvas.queryByRole("region", { name: "Vorschau" })).toBeNull();
    await userEvent.click(canvas.getByRole("button", { name: "Vorschau" }));
    await expect(canvas.queryByRole("textbox", { name: "Text in Markdown" })).toBeNull();
  },
};
