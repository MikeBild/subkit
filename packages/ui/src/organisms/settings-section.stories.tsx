import type { Meta, StoryObj } from "@storybook/react-vite";
import { Button } from "@ui/atoms/button";
import { Switch } from "@ui/atoms/switch";
import { deSamples as S } from "@ui/i18n/samples";
import type { RunOutcome } from "@ui/lib/run-history";
import { SegmentedControl } from "@ui/molecules/segmented-control";
import { SettingsRow } from "@ui/molecules/settings-row";
import { expect, within } from "storybook/test";
import { SettingsSection } from "./settings-section";

const usage = (seed: number): RunOutcome[] =>
  Array.from({ length: 14 }, (_, index) => ((seed + index) % 4 === 0 ? "none" : "success"));

const meta = {
  title: "Organisms/SettingsSection",
  component: SettingsSection,
  args: { title: "Anbieter", description: S.whichAi },
} satisfies Meta<typeof SettingsSection>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Rows: Story = {
  tags: ["visual"],
  render: (args) => (
    <SettingsSection {...args} actions={<Button variant="outline">+ Anbieter</Button>}>
      <SettingsRow id="anthropic" label="Anthropic" hint={S.forAll}>
        <Button size="sm" variant="outline">
          Ersetzen
        </Button>
      </SettingsRow>
      <SettingsRow id="fallback" label="Ersatzmodell" hint="Bei Ausfall">
        <Switch id="fallback" defaultChecked />
      </SettingsRow>
      <SettingsRow id="theme" label="Darstellung" rawLabel>
        <SegmentedControl
          label="Darstellung"
          value="light"
          onValueChange={() => {}}
          options={[
            { value: "light", label: "Hell" },
            { value: "dark", label: "Dunkel" },
          ]}
        />
      </SettingsRow>
    </SettingsSection>
  ),
};

export const Table: Story = {
  tags: ["visual"],
  args: {
    title: "Alle",
    description: undefined,
    table: {
      label: "Verbindungen",
      columns: ["Name", "Anmeldung", "Umgebung"],
      stateColumn: "Zustand",
      usageColumn: "Nutzung",
      rows: [
        {
          id: "gh",
          name: S.publicRepo,
          cells: ["Ohne Anmeldung", "Test"],
          state: { label: "Aktiv", tone: "success" },
          usage: usage(1),
        },
        {
          id: "mail",
          name: "Mail",
          cells: ["Google-Konto", "Echtbetrieb"],
          state: { label: "Aktiv", tone: "success" },
          usage: usage(2),
        },
        {
          id: "ga",
          name: "Google Analytics",
          cells: ["Braucht dich", "Echtbetrieb"],
          state: { label: "Abgelaufen", tone: "warning" },
          usage: usage(3),
        },
      ],
    },
  },
  play: async ({ canvasElement }) => {
    const table = within(canvasElement).getByRole("table", { name: "Verbindungen" });
    await expect(within(table).getAllByRole("row")).toHaveLength(4);
    await expect(canvasElement.querySelector('[data-kind="github"]')).not.toBeNull();
  },
};

export const Chart: Story = {
  args: {
    title: "Nutzung & Budget",
    description: "12,40 $ von 50 $ in diesem Monat",
    chart: {
      label: "Kosten der letzten 30 Tage",
      values: Array.from({ length: 30 }, (_, index) => 0.4 + ((index * 7) % 26) / 10),
    },
  },
  play: async ({ canvasElement }) => {
    await expect(
      within(canvasElement).getByRole("img", { name: "Kosten der letzten 30 Tage" }),
    ).toBeVisible();
  },
};
