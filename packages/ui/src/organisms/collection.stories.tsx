import type { Meta, StoryObj } from "@storybook/react-vite";
import { useCollection } from "@ui/hooks/use-collection";
import { de } from "@ui/i18n/de";
import { deSamples as S } from "@ui/i18n/samples";
import type { CollectionConfig, CollectionState } from "@ui/lib/collection";
import type { FlowStep } from "@ui/lib/flow-vocabulary";
import type { RunOutcome } from "@ui/lib/run-history";
import { expect, fn, userEvent, within } from "storybook/test";
import { Collection, type CollectionEntry } from "./collection";

interface Flow {
  id: string;
  pinned?: boolean;
  title: string;
  cat: string;
  state: "on" | "off" | "failing";
  steps: FlowStep[];
  history: RunOutcome[];
  last: string;
}

const days = (seed: number, failing = false): RunOutcome[] =>
  Array.from({ length: 14 }, (_, index) => {
    if (failing && index >= 12) return "fail";
    const value = (seed * 31 + index * 7) % 10;
    return value < 2 ? "none" : value === 9 ? "fail" : "success";
  });

const NAMES = [
  [
    "Rechnungen ablegen",
    "Finanzen",
    [
      { label: S.daily },
      { label: "Mail", detail: "Rechnungen" },
      { label: "Drive", detail: "Ablegen" },
    ],
  ],
  [
    S.paypal,
    "Finanzen",
    [
      { label: S.daily },
      { label: "Drive", detail: "CSV lesen" },
      { label: "KI", detail: "Abgleichen" },
      { label: "Mail", detail: "an dich" },
    ],
  ],
  [
    "Offene Issues",
    "Entwicklung",
    [
      { label: "Montags 07:00" },
      { label: "GitHub", detail: "Issues lesen" },
      { label: "Eingang", detail: "Liste" },
    ],
  ],
  [
    "Release-Notizen",
    "Entwicklung",
    [
      { label: "Bei jedem Release" },
      { label: "GitHub", detail: "Commits" },
      { label: "KI", detail: "Entwurf" },
      { label: "Notion", detail: "Seite" },
    ],
  ],
  [
    S.searchConsole,
    "Marketing",
    [
      { label: S.daily8 },
      { label: "Analytics", detail: "Klicks" },
      { label: "Mail", detail: "an dich" },
    ],
  ],
  [
    "Neue Leads ins CRM",
    "Vertrieb",
    [
      { label: "Formular gesendet" },
      { label: "KI", detail: "Erkennen" },
      { label: "HubSpot", detail: "Kontakt" },
    ],
  ],
] as const;

const flows: Flow[] = Array.from({ length: 18 }, (_, index) => {
  const [title, cat, steps] = NAMES[index % NAMES.length] ?? NAMES[0];
  const state = index === 1 || index === 4 ? "failing" : index % 5 === 3 ? "off" : "on";
  return {
    id: `f${index}`,
    title: index < NAMES.length ? title : `${title} ${Math.floor(index / NAMES.length) + 1}`,
    cat,
    state,
    steps: [...steps],
    history: days(index, state === "failing"),
    last: state === "off" ? "nur auf Abruf" : `heute 0${index % 9}:00`,
  };
});

const config: CollectionConfig<Flow> = {
  id: (flow) => flow.id,
  text: (flow) => `${flow.title} ${flow.cat}`,
  filters: [
    { id: "all", label: "Alle", test: () => true, dot: "bg-foreground" },
    {
      id: "needs",
      label: "Braucht dich",
      test: (flow) => flow.state === "failing",
      dot: "bg-destructive",
    },
    { id: "on", label: "Ein", test: (flow) => flow.state === "on", dot: "bg-success" },
    { id: "off", label: "Aus", test: (flow) => flow.state === "off", dot: "bg-muted-foreground" },
  ],
  groupings: [
    { id: "cat", label: "Kategorie", key: (flow) => flow.cat },
    { id: "state", label: "Zustand", key: (flow) => flow.state },
    { id: "none", label: "Keine", key: null },
  ],
  top: [{ id: "pinned", label: "Angeheftet", test: (flow) => flow.pinned === true }],
  order: ["Finanzen", "Entwicklung"],
  limit: 4,
};

const open = fn();
const done = fn();

const entry = (flow: Flow): CollectionEntry => ({
  title: flow.title,
  sub: flow.cat,
  meta: flow.last,
  chain: flow.steps,
  bars: flow.history,
  state:
    flow.state === "failing"
      ? { label: S.failed, tone: "danger", hint: S.lastRunFailed }
      : undefined,
  onOpen: () => open(flow.id),
});

function Harness({
  items = flows,
  selectable = false,
  keyboard = false,
  defaultState,
  loading = false,
}: {
  items?: Flow[];
  selectable?: boolean;
  keyboard?: boolean;
  defaultState?: Partial<CollectionState>;
  loading?: boolean;
}) {
  const model = useCollection(loading ? [] : items, config, { defaultState });
  return (
    <Collection
      model={model}
      entry={entry}
      selectable={selectable}
      keyboard={keyboard}
      onDone={(flow) => done([flow])}
      bulkActions={[
        { id: "done", label: "Erledigen", onAction: done },
        { id: "later", label: S.later, onAction: fn() },
      ]}
      loading={loading}
      footerExtra={S.newestFirst}
    />
  );
}

const meta = {
  title: "Organisms/Collection",
  component: Harness,
  args: { selectable: false },
} satisfies Meta<typeof Harness>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Tiles: Story = { tags: ["visual"] };

export const Rows: Story = { tags: ["visual"], args: { defaultState: { view: "rows" } } };

export const LoadingTiles: Story = {
  tags: ["visual"],
  args: { loading: true },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByText("Wird geladen …")).toBeInTheDocument();
    await expect(canvas.queryByText("Leer.")).toBeNull();
  },
};

export const LoadingRows: Story = {
  tags: ["visual"],
  args: { loading: true, defaultState: { view: "rows" } },
};

export const Empty: Story = {
  args: { items: [] },
  play: async ({ canvasElement }) => {
    await expect(within(canvasElement).getByText("Leer.")).toBeVisible();
  },
};

export const SearchWithoutMatch: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.type(canvas.getByRole("searchbox", { name: "Suchen" }), "zzz");
    await expect(canvas.getByText("Kein Treffer.")).toBeVisible();
    await expect(canvas.getByText(de.collection.footer(0, 18))).toHaveAttribute(
      "title",
      expect.stringContaining(S.newestFirst),
    );
  },
};

export const FilterAndMore: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const finance = canvas.getByRole("region", { name: "Finanzen" });
    await expect(within(finance).getAllByRole("listitem").length).toBe(4);
    await userEvent.click(within(finance).getByRole("button", { name: de.collection.more(6) }));
    await expect(within(finance).getAllByRole("listitem").length).toBe(6);
    await userEvent.click(canvas.getByRole("button", { name: /Braucht dich/ }));
    await expect(canvas.getByText(de.collection.footer(2, 18))).toHaveAttribute(
      "title",
      expect.stringContaining(S.newestFirst),
    );
  },
};

export const CollapseGroup: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const toggle = canvas.getByRole("button", { name: /^Entwicklung/ });
    await userEvent.click(toggle);
    await expect(toggle).toHaveAttribute("aria-expanded", "false");
    await expect(
      within(canvas.getByRole("region", { name: "Entwicklung" })).queryAllByRole("listitem"),
    ).toHaveLength(0);
  },
};

export const BulkSelection: Story = {
  args: { selectable: true, defaultState: { view: "rows", group: "none" } },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.click(
      canvas.getByRole("checkbox", { name: de.collection.select("Rechnungen ablegen") }),
    );
    await userEvent.click(
      canvas.getByRole("checkbox", { name: de.collection.select("Offene Issues") }),
    );
    const bar = canvas.getByRole("toolbar", { name: "Auswahl" });
    await expect(bar).toHaveTextContent(de.collection.selected(2));
    await userEvent.click(within(bar).getByRole("button", { name: "Erledigen" }));
    await expect(done).toHaveBeenCalled();
    await expect(canvas.queryByRole("toolbar", { name: "Auswahl" })).toBeNull();
  },
};

export const OpenTile: Story = {
  play: async ({ canvasElement }) => {
    await userEvent.click(within(canvasElement).getByRole("button", { name: "Offene Issues" }));
    await expect(open).toHaveBeenCalledWith("f2");
  },
};

export const Pinned: Story = {
  tags: ["visual"],
  args: { items: flows.map((flow, index) => ({ ...flow, pinned: index === 5 })) },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const regions = canvas.getAllByRole("region");
    await expect(regions[0]).toHaveAccessibleName("Angeheftet");
  },
};

export const ResetFilter: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.type(canvas.getByRole("searchbox", { name: "Suchen" }), "zzz");
    await userEvent.click(canvas.getByRole("button", { name: de.collection.reset }));
    await expect(canvas.getByRole("searchbox", { name: "Suchen" })).toHaveValue("");
  },
};

export const Keyboard: Story = {
  args: { selectable: true, keyboard: true, defaultState: { view: "rows", group: "none" } },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.keyboard("/");
    await expect(canvas.getByRole("searchbox", { name: "Suchen" })).toHaveFocus();
    await userEvent.keyboard("{Escape}");
    (document.activeElement as HTMLElement | null)?.blur();
    await userEvent.keyboard("jj");
    const active = canvasElement.querySelector("[data-active]");
    await expect(active).toHaveTextContent(S.paypal);
    await userEvent.keyboard("x");
    await expect(canvas.getByRole("toolbar", { name: "Auswahl" })).toBeVisible();
    await userEvent.keyboard("e");
    await expect(done).toHaveBeenCalled();
  },
};
