import type { Decorator, Meta, StoryObj } from "@storybook/react-vite";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { expect, fn, userEvent, waitFor, within } from "storybook/test";
import { withI18n } from "@/lib/story-i18n";
import { FileTextDialog } from "./file-text-dialog";

const withQuery: Decorator = (Story) => (
  <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
    <Story />
  </QueryClientProvider>
);

const meta = {
  title: "Features/Knowledge/FileTextDialog",
  component: FileTextDialog,
  tags: ["visual"],
  decorators: [withI18n, withQuery],
  args: {
    open: true,
    fileId: "f1",
    name: "notes.md",
    load: fn(async () => "# Notes\n\nFirst line"),
    save: fn(async () => {}),
    onClose: fn(),
    onSaved: fn(),
  },
} satisfies Meta<typeof FileTextDialog>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Loaded: Story = {
  play: async ({ canvasElement }) => {
    const body = within(canvasElement.ownerDocument.body);
    const editor = await body.findByTestId("kn-files-text-editor");
    await waitFor(() => expect(editor).toBeVisible());
    await expect(body.getByTestId("kn-files-text-save")).toBeDisabled();
  },
};

export const SaveRefusedKeepsDraft: Story = {
  args: { save: fn(async () => Promise.reject(new Error("refused"))) },
  play: async ({ canvasElement }) => {
    const body = within(canvasElement.ownerDocument.body);
    const editor = await body.findByTestId("kn-files-text-editor");
    const field = within(editor).getByRole("textbox");
    await userEvent.type(field, " more");
    await userEvent.click(body.getByTestId("kn-files-text-save"));
    const failed = await body.findByTestId("kn-files-text-failed");
    await waitFor(() => expect(failed).toBeVisible());
    await waitFor(() => expect(field).toHaveValue("# Notes\n\nFirst line more"));
  },
};

export const LoadFailed: Story = {
  args: { load: fn(async () => Promise.reject(new Error("gone"))) },
  play: async ({ canvasElement }) => {
    const body = within(canvasElement.ownerDocument.body);
    const alert = await body.findByRole("alert");
    await waitFor(() => expect(alert).toBeVisible());
  },
};
