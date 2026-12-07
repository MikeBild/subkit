import type { Meta, StoryObj } from "@storybook/react-vite";
import { deSamples as S } from "@ui/i18n/samples";
import { expect, within } from "storybook/test";
import { EntityCell } from "./entity-cell";

const meta = {
  title: "Molecules/EntityCell",
  component: EntityCell,
  args: { name: S.publicRepo, meta: "Ohne Anmeldung · vor 5 Min" },
} satisfies Meta<typeof EntityCell>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {
  tags: ["visual"],
  play: async ({ canvasElement }) => {
    await expect(canvasElement.querySelector('[data-kind="github"]')).not.toBeNull();
    await expect(within(canvasElement).getByText(S.publicRepo)).toBeVisible();
  },
};

export const Classified: Story = {
  tags: ["visual"],
  render: () => (
    <div className="flex flex-col gap-3">
      {["Mail", "Google Drive", "Notion: Team-Wiki", "umsatz.csv", "Passkey", "Unbekannt"].map(
        (name) => (
          <EntityCell key={name} name={name} meta="zuletzt heute" />
        ),
      )}
    </div>
  ),
};

export const ExplicitKind: Story = {
  args: { name: "Firmen-Wiki", kind: "library", meta: undefined },
};
