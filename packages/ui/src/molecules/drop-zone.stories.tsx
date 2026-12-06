import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, fn, userEvent, within } from "storybook/test";
import { moleculesASamples } from "../i18n/samples/molecules-a";
import { DropZone } from "./drop-zone";

const s = moleculesASamples.de.drop;

const meta = {
  title: "Molecules/DropZone",
  component: DropZone,
  args: {
    title: s.title,
    hint: s.hint,
    accept: ".csv,.pdf,.json",
    testId: "drop",
    onFiles: fn(),
  },
  decorators: [(Story) => <div className="max-w-md">{Story()}</div>],
} satisfies Meta<typeof DropZone>;

export default meta;
type Story = StoryObj<typeof meta>;

const file = (name: string, type: string) => new File(["id;amount\n1;42,00"], name, { type });

export const Default: Story = {
  play: async ({ args, canvasElement }) => {
    const input = within(canvasElement).getByTestId("drop-input");
    await userEvent.upload(input, file("rechnungen.csv", "text/csv"));
    await expect(args.onFiles).toHaveBeenCalledTimes(1);
    const [files] = (args.onFiles as ReturnType<typeof fn>).mock.calls[0] ?? [];
    await expect(files).toHaveLength(1);
  },
};

export const Multiple: Story = {
  args: { title: s.many, hint: s.manyHint, accept: ".pdf", multiple: true },
  play: async ({ args, canvasElement }) => {
    const input = within(canvasElement).getByTestId("drop-input");
    await userEvent.upload(input, [
      file("beleg-01.pdf", "application/pdf"),
      file("beleg-02.pdf", "application/pdf"),
    ]);
    const [files] = (args.onFiles as ReturnType<typeof fn>).mock.calls[0] ?? [];
    await expect(files).toHaveLength(2);
  },
};

export const Compact: Story = {
  tags: ["visual"],
  render: (args) => <DropZone title={args.title} onFiles={args.onFiles} compact />,
};

export const Disabled: Story = {
  args: { disabled: true },
  play: async ({ canvasElement }) => {
    await expect(within(canvasElement).getByTestId("drop-input")).toBeDisabled();
  },
};
