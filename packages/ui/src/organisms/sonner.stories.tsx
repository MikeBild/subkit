import type { Meta, StoryObj } from "@storybook/react-vite";
import { Button } from "@ui/atoms/button";
import { organismsSamples } from "@ui/i18n/samples/organisms";
import { toast } from "sonner";
import { expect, userEvent, waitFor, within } from "storybook/test";
import { Toaster } from "./sonner";

const s = organismsSamples.de.sonner;

type Kind = "success" | "error" | "info" | "loading";

function Demo({ kind, position }: { kind: Kind; position: "top-center" | "bottom-right" }) {
  const show = () => {
    if (kind === "success") toast.success(s.success, { description: s.successBody });
    else if (kind === "error") toast.error(s.error, { description: s.errorBody });
    else if (kind === "loading") toast.loading(s.info);
    else toast.info(s.info);
  };
  return (
    <>
      <Button variant="outline" onClick={show}>
        {s.show}
      </Button>
      <Toaster position={position} />
    </>
  );
}

const meta = {
  title: "Organisms/Toaster",
  component: Demo,
  args: { kind: "success", position: "bottom-right" },
  argTypes: {
    kind: { control: "inline-radio", options: ["success", "error", "info", "loading"] },
    position: { control: "inline-radio", options: ["top-center", "bottom-right"] },
  },
  afterEach: () => {
    toast.dismiss();
  },
} satisfies Meta<typeof Demo>;

export default meta;
type Story = StoryObj<typeof meta>;

const showsToast =
  (title: string): NonNullable<Story["play"]> =>
  async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const body = within(canvasElement.ownerDocument.body);
    await userEvent.click(canvas.getByRole("button", { name: s.show }));
    await waitFor(() =>
      expect(body.getAllByText(title).some((node) => node.checkVisibility())).toBe(true),
    );
  };

export const Success: Story = { play: showsToast(s.success) };

export const ErrorToast: Story = { args: { kind: "error" }, play: showsToast(s.error) };

export const Info: Story = {
  args: { kind: "info", position: "top-center" },
  play: showsToast(s.info),
};

export const Loading: Story = { args: { kind: "loading" }, play: showsToast(s.info) };

export const AnnouncedAsStatus: Story = {
  play: async (context) => {
    await showsToast(s.success)(context);
    const body = within(context.canvasElement.ownerDocument.body);
    await expect(
      body.getAllByRole("status").some((node) => node.textContent?.includes(s.success)),
    ).toBe(true);
  },
};
