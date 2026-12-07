import { describe, expect, test } from "bun:test";
import { rowChange, withLeaving } from "@ui/hooks/use-row-motion";
import {
  type DataTableColumn,
  opensRow,
  orderGroupedRows,
  priorityClass,
  rowLinkColumn,
  tableColumnWidths,
} from "@ui/lib/table";
import { DataTable } from "@ui/organisms/data-table";
import { FilterBar } from "@ui/organisms/filter-bar";
import { JSDOM } from "jsdom";
import { renderToStaticMarkup } from "react-dom/server";

type Row = { id: string; name: string; owner: string };

const columns: DataTableColumn<Row>[] = [
  { id: "name", header: "Name", cell: (row) => row.name },
  { id: "owner", header: "Owner", cell: (row) => row.owner, priority: "low" },
];

const ROWS: Row[] = [
  { id: "a", name: "Alpha", owner: "x" },
  { id: "b", name: "Beta", owner: "y" },
];

function table(props: Partial<Parameters<typeof DataTable<Row>>[0]> = {}) {
  return renderToStaticMarkup(
    <DataTable<Row>
      columns={columns}
      data={ROWS}
      getRowId={(row) => row.id}
      empty={<p>none</p>}
      collectionId="t"
      {...props}
    />,
  );
}

describe("DataTable", () => {
  test("a filter bar in the toolbar becomes a left filter column above the grouping", () => {
    const html = table({
      toolbar: <FilterBar search={{ value: "", onChange() {}, placeholder: "Suchen" }} />,
      groupingTabs: <span>Gruppierung</span>,
    });
    expect(html).toContain('data-sk-slot="list-filter-panel"');
    expect(html).toContain("min-[1600px]:grid-cols-[280px_minmax(0,1fr)]");
    expect(html).toContain("min-[1600px]:pl-4");
    expect(html.indexOf('data-sk-slot="list-filter-panel"')).toBeLessThan(
      html.indexOf("Gruppierung"),
    );
  });

  test("a list without a filter bar sits flush and draws no toolbar strip", () => {
    const html = table();
    expect(html).not.toContain("min-[1600px]:pl-4");
    expect(html).not.toContain('data-sk-slot="list-toolbar"');
    expect(html).toContain('data-testid="t-count"');
    expect(html).toContain("Ergebnisse: 2");
  });

  test("groups stay contiguous on desktop and mobile and keep their order inside", () => {
    const html = table({
      data: [...ROWS, { id: "c", name: "Gamma", owner: "x" }],
      grouping: { getKey: (row) => row.owner, label: (key) => `Team ${key}` },
    });
    const desktop = html.slice(
      html.indexOf('data-testid="t-desktop"'),
      html.indexOf('data-testid="t-mobile"'),
    );
    expect(desktop.indexOf("Alpha")).toBeLessThan(desktop.indexOf("Gamma"));
    expect(desktop.indexOf("Gamma")).toBeLessThan(desktop.indexOf("Beta"));
    expect(desktop).toContain("Team x");
    expect((html.match(/data-slot="group-heading"/g) ?? []).length).toBe(4);
  });

  test("the empty and error slots replace the rows", () => {
    expect(table({ data: [] })).toContain("<p>none</p>");
    const failed = table({ error: <p>broken</p> });
    expect(failed).toContain("<p>broken</p>");
    expect(failed).toContain('data-sk-state="error"');
  });

  test("an endless list ends in a sentinel while there is more", () => {
    const more = table({
      infinite: { fetchNextPage() {}, hasNextPage: true, isFetchingNextPage: false },
    });
    expect(more).toContain('data-testid="t-more"');
    expect(more).toContain('data-testid="t-mobile-more"');
    const done = table({
      infinite: { fetchNextPage() {}, hasNextPage: false, isFetchingNextPage: false },
    });
    expect(done).not.toContain('data-testid="t-more"');
  });

  test("loading draws column-shaped rows, invisible before the delay", () => {
    const html = table({ pending: true });
    expect(html).toContain('data-testid="t-skeleton-row-2"');
    expect(html).toContain('data-loading-phase="reserve"');
  });

  test("the phone loading cards sit in the same bordered list as the loaded cards", () => {
    const loading = new JSDOM(table({ pending: true })).window.document;
    const loaded = new JSDOM(table()).window.document;
    const frame = (doc: Document) =>
      doc
        .querySelector('[data-testid="t-mobile"] > div')
        ?.className.split(" ")
        .slice(0, 4)
        .join(" ");
    expect(frame(loading)).toBe("grid divide-y rounded-lg border");
    expect(frame(loading)).toBe(frame(loaded));
  });

  test("cards when narrow, low-priority columns only when wide", () => {
    expect(priorityClass("low")).toBe("hidden @4xl:table-cell");
    expect(priorityClass("high")).toBeUndefined();
    const html = table();
    expect(html).toContain("hidden @4xl:table-cell");
    expect(html).toContain("@xl:block");
    expect(html).toContain("@xl:hidden");
  });

  test("a phone card reads like a row: the name as link, then up to two facts", () => {
    type Run = { id: string; name: string; kind: string; size: string; started: string };
    const html = renderToStaticMarkup(
      <DataTable<Run>
        collectionId="r"
        columns={[
          { id: "name", header: "Name", cell: (row) => row.name },
          { id: "kind", header: "Kind", cell: (row) => row.kind },
          { id: "started", header: "Started", cell: (row) => row.started, cardLabel: true },
          { id: "size", header: "Size", cell: (row) => row.size },
        ]}
        data={[{ id: "a", name: "Alpha", kind: "Web API", size: "12 KB", started: "today" }]}
        onOpen={() => {}}
        rowActions={() => <button type="button">Menu</button>}
        empty={null}
      />,
    );
    const card = html.slice(html.lastIndexOf("<div", html.indexOf('data-testid="r-mobile-row-0"')));
    expect(card).toContain('data-testid="r-mobile-row-link-0"');
    expect(card.match(/data-sk-slot="card-fact"/g)).toHaveLength(2);
    expect(card).toContain("Started today");
    expect(card).not.toContain("12 KB");
    expect(card).toContain("span 3");
  });

  test("only rows that can open expose navigation on desktop and mobile", () => {
    type Item = { name: string; available: boolean };
    const html = renderToStaticMarkup(
      <DataTable<Item>
        collectionId="availability"
        columns={[
          { id: "name", header: "Name", cell: (row) => row.name },
          { id: "status", header: "Status", cell: () => "ok" },
        ]}
        data={[
          { name: "Available", available: true },
          { name: "Unavailable", available: false },
        ]}
        onOpen={() => {}}
        canOpen={(row) => row.available}
        rowHref={(row) => (row.available ? "/workflows/available" : null)}
        rowActions={() => <button type="button">Action</button>}
        empty={null}
      />,
    );
    const document = new JSDOM(html).window.document;
    const head = document.querySelector('[data-slot="row-actions-head"]');
    expect(head?.textContent).toBe("Aktionen");
    const available = document.querySelector('[data-testid="availability-row-0"]');
    const unavailable = document.querySelector('[data-testid="availability-row-1"]');
    expect(available?.classList.contains("cursor-pointer")).toBe(true);
    expect(unavailable?.classList.contains("cursor-pointer")).toBe(false);
    expect(unavailable?.querySelector("a")).toBeNull();
    expect(document.querySelectorAll('a[href="/workflows/available"]')).toHaveLength(2);
  });
});

describe("table helpers", () => {
  test("column widths reserve the action space from declared proportions", () => {
    expect(tableColumnWidths(["w-[50%]", "w-[50%]"], { actions: "menu" })).toEqual([
      "calc(50.0000cqw - 2.2500rem)",
      "calc(50.0000cqw - 2.2500rem)",
    ]);
    expect(tableColumnWidths([undefined, undefined], { actions: false })).toEqual([
      "calc(50.0000cqw - 0.0000rem)",
      "calc(50.0000cqw - 0.0000rem)",
    ]);
  });

  test("the row link stays on the naming column and skips columns with links", () => {
    const usedBy = { id: "used_by", interactive: true };
    expect(rowLinkColumn([{ id: "name" }, usedBy], "name")).toBe("name");
    expect(rowLinkColumn([usedBy, { id: "status" }], "name")).toBe("status");
    expect(rowLinkColumn([usedBy], "name")).toBeUndefined();
  });

  test("a control or a portal menu item never opens the row", () => {
    const { window } = new JSDOM(
      '<table><tr id="row"><td><span id="cell">Name</span><button id="menu">x</button></td></tr></table><div role="menu"><div role="menuitem" id="item">Delete</div></div>',
    );
    const byId = (id: string) => window.document.getElementById(id) as Element;
    const click = (id: string) => opensRow({ target: byId(id), currentTarget: byId("row") });
    expect(click("cell")).toBe(true);
    expect(click("menu")).toBe(false);
    expect(click("item")).toBe(false);
  });

  test("grouped rows keep the server order inside a group", () => {
    const rows = [
      { id: "1", group: "b" },
      { id: "2", group: "a" },
      { id: "3", group: "b" },
    ];
    expect(orderGroupedRows(rows, (row) => row.group).map((row) => row.id)).toEqual([
      "2",
      "1",
      "3",
    ]);
  });

  test("row motion marks inserted rows and fades rows where they stood", () => {
    const rows = (ids: string[]) => ids.map((id) => ({ id, row: id }));
    expect([...rowChange(rows(["a", "b"]), rows(["n", "a", "b"])).arrived]).toEqual(["n"]);
    expect(rowChange(rows(["a", "b", "c"]), rows(["x", "y", "a"])).left).toEqual([]);
    const change = rowChange(rows(["a", "b", "c"]), rows(["a", "c"]));
    expect(withLeaving(["a", "c"], change.left).map((entry) => entry.leaving)).toEqual([
      false,
      true,
      false,
    ]);
  });
});
