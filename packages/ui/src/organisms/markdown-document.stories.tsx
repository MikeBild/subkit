import type { Meta, StoryObj } from "@storybook/react-vite";
import { organismsSamples } from "@ui/i18n/samples/organisms";
import { uiDicts } from "@ui/lib/ui-context";
import { expect, userEvent, within } from "storybook/test";
import { CodeBlock, MarkdownDocument } from "./markdown-document";

const s = organismsSamples.de.markdown;
const t = uiDicts.de;

const meta = {
  title: "Organisms/MarkdownDocument",
  component: MarkdownDocument,
  args: { text: s.doc },
  decorators: [
    (Story) => (
      <div className="max-w-4xl">
        <Story />
      </div>
    ),
  ],
} satisfies Meta<typeof MarkdownDocument>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Document: Story = { tags: ["visual"] };

export const Short: Story = { args: { text: s.short, toc: false }, tags: ["visual"] };

export const WithCode: Story = {
  args: { text: `${s.doc}\n\n${s.code}` },
  parameters: { a11y: { test: "todo" } },
  tags: ["visual"],
};

export const Compact: Story = { args: { compact: true }, tags: ["visual"] };

export const Empty: Story = { args: { text: "" }, tags: ["visual"] };

export const LongText: Story = { args: { text: s.long }, tags: ["visual"] };

export const UnderTitle: Story = {
  args: { underTitle: s.doc.split("\n")[0]?.replace(/^#\s*/, "") ?? "" },
  tags: ["visual"],
};

export const SourceToggle: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const view = canvas.getByRole("group", { name: t.md.viewLabel });
    await userEvent.click(within(view).getByRole("button", { name: t.md.source }));
    await expect(within(view).getByRole("button", { name: t.md.source })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    await expect(canvas.getByRole("button", { name: t.md.copySource })).toBeVisible();
    await userEvent.click(within(view).getByRole("button", { name: t.md.rendered }));
    await expect(canvas.getAllByRole("table")).toHaveLength(1);
  },
};

export const Code: Story = {
  parameters: { a11y: { test: "todo" } },
  render: () => (
    <CodeBlock code={'{ "schedule": "0 8 * * 1-5", "connector": "stripe" }'} lang="json" />
  ),
  tags: ["visual"],
};
