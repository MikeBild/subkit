import { expect } from "bun:test";
import { INBOX_ATTENTION, INBOX_CLIPS, INBOX_ROWS } from "@shared/attention-entries.fixtures.ts";
import { type Journey, journeys, json, mount } from "./journey-fixtures";
import { ALL_PERMISSIONS, attentionWith, intakeEntry, NOW } from "./workspace-journey-fixtures";

const isolated = journeys(import.meta.path);
type Entry = (typeof INBOX_ATTENTION)[number];
const keyOf = (item: Entry) => `${item.id}|${item.class}|${item.reason}`;

function server(options: { refuse?: boolean } = {}) {
  const hidden = new Map<string, Record<string, unknown>>();
  const discarded = new Set<string>();
  const clips = INBOX_CLIPS.map((clip, index) => ({
    ...intakeEntry,
    id: `00000000-0000-4000-8000-00000000000${index}`,
    title: clip.title,
    category: clip.category,
    original_snapshot: { ...intakeEntry.original_snapshot, source_url: clip.source_url },
  }));
  const openClips = () => clips.filter((clip) => !discarded.has(clip.id));
  const rows = () => {
    const own = openClips().filter(
      (clip) => clip.category === "support" || !clip.original_snapshot.source_url,
    ).length;
    return own + (openClips().length > own ? 1 : 0);
  };
  const hide = (extra: Record<string, unknown>) => async (_url: URL, init?: RequestInit) => {
    if (options.refuse) return json({ code: "internal", message: "no" }, 500);
    const { attention_key } = JSON.parse(String(init?.body));
    hidden.set(attention_key, { snoozed_until: "2027-01-01T08:00:00.000Z", ...extra });
    return { attention_key, snoozed: true, until: "2027-01-01T08:00:00.000Z" };
  };
  return {
    "GET /v1/attention": () => ({
      ...attentionWith(
        INBOX_ATTENTION.filter((item) => !hidden.has(keyOf(item))).flatMap((item) =>
          item.id !== "intake"
            ? [item]
            : openClips().length === 0
              ? []
              : [{ ...item, counts: { intake: openClips().length, intake_entries: rows() } }],
        ),
      ),
      snoozed: INBOX_ATTENTION.flatMap((item) => {
        const entry = hidden.get(keyOf(item));
        return entry ? [{ ...item, attention_key: keyOf(item), ...entry }] : [];
      }),
    }),
    "POST /v1/attention/dismiss": hide({ dismissed: true }),
    "POST /v1/attention/snooze": hide({}),
    "POST /v1/attention/unsnooze": (_url: URL, init?: RequestInit) => {
      const { attention_key } = JSON.parse(String(init?.body));
      hidden.delete(attention_key);
      return { attention_key, snoozed: false, until: null };
    },
    "GET /v1/intake/items": (url: URL) => ({
      items: url.searchParams.get("state") === "discarded" ? [] : openClips(),
    }),
    "PATCH /v1/intake/items/.+": (url: URL) => {
      const id = url.pathname.split("/").at(-1) ?? "";
      discarded.add(id);
      return { ...clips.find((clip) => clip.id === id), state: "discarded", updated_at: NOW };
    },
  };
}

function counters(app: Journey) {
  const heading = app.dom.window.document.querySelector('[data-slot="collection-page"] h1 span');
  return {
    title: heading?.textContent ?? "0",
    rail: app.find("nav-intake-count")?.textContent ?? "0",
    header: app.find("shell-activity-waiting")?.textContent ?? "0",
  };
}
const all = (count: number) => ({
  title: String(count),
  rail: String(count),
  header: String(count),
});
const rowsOf = (app: Journey) => [
  ...app.dom.window.document.querySelectorAll<HTMLElement>('[data-slot="collection"] li'),
];
const rowOf = (app: Journey, title: string) => {
  const row = rowsOf(app).find((entry) => entry.textContent?.includes(title));
  if (!row) throw new Error(`${title} is not listed`);
  return row;
};
const select = (app: Journey, title: string) =>
  app.pressElement(rowOf(app, title).querySelector('[role="checkbox"]') as Element);
const open = (refuse = false) =>
  mount("/intake", {
    locale: "de",
    permissions: ALL_PERMISSIONS,
    routes: server({ refuse }) as never,
  });

isolated("Inbox counters › title, rail and header show the number of listed rows", async () => {
  const app = await open();
  expect(rowsOf(app)).toHaveLength(INBOX_ROWS);
  expect(counters(app)).toEqual(all(INBOX_ROWS));
});

isolated("Inbox counters › done is kept on the server and can be taken back", async () => {
  const app = await open();
  await select(app, "connector-b");
  await app.clickText(app.t("ibx.done"));
  await app.settle();
  expect(app.seen).toContain("POST /v1/attention/dismiss");
  expect(counters(app)).toEqual(all(INBOX_ROWS - 1));

  await app.click("inbox-archive-toggle");
  await app.settle();
  const row = rowOf(app, "connector-b");
  expect(row.textContent).toContain(app.t("ibx.untilChanged"));
  await app.pressElement(
    [...row.querySelectorAll("button")].find(
      (button) => button.textContent === app.t("overview.snoozed.showAgain"),
    ) as Element,
  );
  await app.click("inbox-archive-toggle");
  await app.settle();
  expect(counters(app)).toEqual(all(INBOX_ROWS));
  expect(app.missingKeys()).toEqual([]);
});

for (const label of ["ibx.done", "ibx.tomorrow"] as const)
  isolated(`Inbox counters › ${label} hides every report behind one row`, async () => {
    const app = await open();
    await select(app, "connector-a");
    await app.clickText(app.t(label));
    await app.settle();
    expect(app.text()).not.toContain("connector-a");
    expect(counters(app)).toEqual(all(INBOX_ROWS - 1));

    await app.click("inbox-archive-toggle");
    await app.settle();
    const rows = rowsOf(app).filter((row) => row.textContent?.includes("connector-a"));
    expect(rows).toHaveLength(1);
    await app.pressElement(rows[0]?.querySelector("button:last-of-type") as Element);
    await app.click("inbox-archive-toggle");
    await app.settle();
    expect(counters(app)).toEqual(all(INBOX_ROWS));
  });

isolated("Inbox counters › done on a bundle of clips lowers every counter by one row", async () => {
  const app = await open();
  await select(app, "heise.de");
  expect(app.byText(app.t("ibx.tomorrow"))).toBeNull();
  await app.clickText(app.t("ibx.done"));
  await app.settle();
  expect(counters(app)).toEqual(all(INBOX_ROWS - 1));
});

isolated("Inbox counters › show again tomorrow lowers every counter", async () => {
  const app = await open();
  await select(app, "connector-b");
  await app.clickText(app.t("ibx.tomorrow"));
  await app.settle();
  expect(app.seen).toContain("POST /v1/attention/snooze");
  expect(counters(app)).toEqual(all(INBOX_ROWS - 1));
});

isolated("Inbox counters › a refused done brings the entry and the count back", async () => {
  const app = await open(true);
  await select(app, "connector-b");
  await app.clickText(app.t("ibx.done"));
  await app.settle();
  expect(app.text()).toContain(app.t("ibx.doneFailed"));
  expect(rowOf(app, "connector-b")).toBeTruthy();
  expect(counters(app)).toEqual(all(INBOX_ROWS));
});
