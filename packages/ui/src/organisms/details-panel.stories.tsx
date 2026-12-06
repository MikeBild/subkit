import type { Meta, StoryObj } from "@storybook/react-vite";
import { de } from "@ui/i18n/de";
import { deSamples as S } from "@ui/i18n/samples";
import { FlowChain } from "@ui/molecules/flow-chain";
import { expect, fn, userEvent, within } from "storybook/test";
import { DetailsPanel } from "./details-panel";

const meta = {
  title: "Organisms/DetailsPanel",
  component: DetailsPanel,
  args: {
    onClose: fn(),
    sections: [
      {
        id: "created",
        title: "Erstellt",
        content: (
          <div className="flex flex-col gap-1">
            <span className="font-medium">Rechnungen ablegen</span>
            <FlowChain steps={[{ label: S.daily }, { label: "Mail" }, { label: "Drive" }]} />
          </div>
        ),
      },
      { id: "resume", title: "Zum Fortsetzen", content: "Wartet auf die Verbindung mit Google." },
      { id: "refs", title: "Bezieht sich auf", content: "Vorlage Mail · Vorlage Drive" },
      { id: "origin", title: "Herkunft", content: "Start-Vorschlag" },
      { id: "related", title: "Verwandt", content: "PayPal-Abgleich" },
    ],
  },
  render: (args) => (
    <div className="h-[32rem] w-80">
      <DetailsPanel {...args} />
    </div>
  ),
} satisfies Meta<typeof DetailsPanel>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {
  tags: ["visual"],
  play: async ({ args, canvasElement }) => {
    const canvas = within(canvasElement);
    const panel = canvas.getByRole("complementary", { name: "Details" });
    await expect(within(panel).getByRole("region", { name: "Zum Fortsetzen" })).toBeVisible();
    await userEvent.click(canvas.getByRole("button", { name: de.details.close }));
    await expect(args.onClose).toHaveBeenCalled();
  },
};

export const WithoutClose: Story = {
  render: (args) => (
    <div className="h-96 w-80">
      <DetailsPanel sections={args.sections} title="Herkunft" />
    </div>
  ),
};

export const FreeContentEscapeCloses: Story = {
  args: {
    sections: [],
    children: <p className="text-sm">Wartet auf die Verbindung mit Google.</p>,
  },
  play: async ({ args, canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByText("Wartet auf die Verbindung mit Google.")).toBeVisible();
    canvas.getByRole("button", { name: de.details.close }).focus();
    await userEvent.keyboard("{Escape}");
    await expect(args.onClose).toHaveBeenCalled();
  },
};
