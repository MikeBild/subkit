import { describe, expect, test } from "bun:test";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { deriveCollection, initialCollectionState } from "@ui/lib/collection";
import type { ReactElement } from "react";
import type { IntakeClip } from "@/api/intake";
import { renderInRouter } from "@/components/cockpit/patterns/test-utils";
import {
  attentionKind,
  clipInboxItems,
  inboxConfig,
  inboxDay,
  sortByUrgency,
  tomorrowMorning,
} from "@/features/inbox/model/inbox-items";
import { de, item, W } from "@/features/overview/model/overview-model-fixtures.ts";
import { translate } from "@/lib/i18n";
import { inboxSearchText } from "@/lib/i18n/inbox-search-test-fixtures";
import { retirementGerman } from "@/lib/i18n/retirement-test-fixtures";
import { INBOX_CLIPS_KEY, InboxPage } from "./inbox";

let clipCount = 0;

function clip(patch: Partial<IntakeClip> & { url?: string } = {}): IntakeClip {
  const { url = "https://www.heise.de/news/1", ...rest } = patch;
  return {
    id: `00000000-0000-4000-8000-${String(++clipCount).padStart(12, "0")}`,
    tenant_id: "t",
    category: "general",
    client_request_id: "c",
    original_snapshot: {
      title: "Clip",
      captured_at: "2026-12-05T07:00:00.000Z",
      body: "b",
      origin: "capture",
      source_url: url,
    },
    title: "Clip",
    body: "b",
    note: "",
    state: "collected",
    version: 1,
    collected_by: { kind: "user", id: "u" },
    admitted_target_kind: null,
    admitted_target_id: null,
    attachment: null,
    group_key: null,
    created_at: "2026-12-05T07:00:00.000Z",
    updated_at: "2026-12-05T07:00:00.000Z",
    ...rest,
  };
}

const links = { t: de, href: () => "/chat/new", entryHref: (id: string) => `/intake/${id}` };

describe("inbox model", () => {
  test("attention items map to approvals, questions, errors and results", () => {
    expect(attentionKind({ class: "failing", reason: "failing" })).toBe("error");
    expect(attentionKind({ class: "decide", reason: "version_awaiting_approval" })).toBe(
      "approval",
    );
    expect(attentionKind({ class: "decide", reason: "awaiting_answer" })).toBe("question");
    expect(attentionKind({ class: "decide", reason: "task_result_ready" })).toBe("result");
  });

  test("clips from one source are bundled into one item with their count", () => {
    const items = clipInboxItems(
      [clip(), clip(), clip({ url: "https://github.com/a" }), clip({ category: "support" })],
      links,
    );
    expect(items.map((entry) => [entry.kind, entry.title])).toEqual([
      ["support", "Clip"],
      ["collected", "heise.de · 2 Clips"],
      ["collected", "Clip"],
    ]);
  });

  test("urgency puts approvals before questions, errors, support, results and clips", () => {
    const sorted = sortByUrgency([
      ...clipInboxItems([clip()], links),
      { ...clipInboxItems([clip()], links)[0]!, id: "e", kind: "error" },
      { ...clipInboxItems([clip()], links)[0]!, id: "a", kind: "approval" },
    ]);
    expect(sorted.map((entry) => entry.kind)).toEqual(["approval", "error", "collected"]);
  });

  test("days group today, yesterday, this week and older; tomorrow is 08:00 next day", () => {
    const now = new Date(2026, 11, 5, 12);
    expect(inboxDay(new Date(2026, 11, 5, 7).toISOString(), now)).toBe("today");
    expect(inboxDay(new Date(2026, 11, 4, 7).toISOString(), now)).toBe("yesterday");
    expect(inboxDay(new Date(2026, 11, 1, 7).toISOString(), now)).toBe("week");
    expect(inboxDay(new Date(2026, 10, 1, 7).toISOString(), now)).toBe("older");
    expect(new Date(tomorrowMorning(now)).getHours()).toBe(8);
    expect(inboxConfig(de, now).limit).toBe(8);
  });
});

for (const locale of ["en", "de"] as const) {
  test(`bug #1328: Inbox search finds localized saved bodies in ${locale}`, () => {
    const note = clip({
      id: "note",
      title: "Depot note",
      body: inboxSearchText.body,
      url: "",
    });
    const unrelated = clip({
      id: "other",
      title: "Depot unrelated",
      body: "Different content",
      url: "",
    });
    const items = clipInboxItems([note, unrelated], links);
    const config = inboxConfig(
      (key, values) => translate(locale, key, values),
      new Date(2026, 11, 5, 12),
    );
    const search = (q: string) =>
      deriveCollection(items, config, initialCollectionState(config, { q })).shown.map(
        (entry) => entry.id,
      );
    expect(search(inboxSearchText.query)).toEqual(["clip:note"]);
    expect(search(inboxSearchText.mixedCaseQuery)).toEqual(["clip:note"]);
    expect(search("Depot")).toEqual(["clip:note", "clip:other"]);
    expect(search("missing")).toEqual([]);
    expect(search("")).toEqual(["clip:note", "clip:other"]);
    expect(items[0]?.detail).toBeUndefined();
  });
}

test("bug #1328: body search preserves bundles, support filters and closed clip visibility", () => {
  const items = clipInboxItems(
    [
      clip({ id: "first", body: "No match" }),
      clip({ id: "second", body: inboxSearchText.query }),
      clip({ id: "support", category: "support", body: inboxSearchText.query }),
      clip({ id: "discarded", state: "discarded", body: inboxSearchText.query, url: "" }),
    ],
    links,
  );
  const config = inboxConfig(de, new Date(2026, 11, 5, 12));
  const state = initialCollectionState(config, { q: inboxSearchText.query });
  expect(deriveCollection(items, config, state).shown.map((entry) => entry.id)).toEqual([
    "clip:support",
    "clips:heise.de",
  ]);
  expect(
    deriveCollection(items, config, { ...state, filter: "support" }).shown.map((entry) => entry.id),
  ).toEqual(["clip:support"]);
});

function cache(): QueryClient {
  return new QueryClient({
    defaultOptions: { queries: { retry: false, staleTime: Number.POSITIVE_INFINITY } },
  });
}

const show = (element: ReactElement, client: QueryClient, locale: "de" | "en" = "de") =>
  renderInRouter(<QueryClientProvider client={client}>{element}</QueryClientProvider>, locale);

const PERMISSIONS = ["intake:read", "intake:write", "execution:read", "workflow:read"];

function seeded(): QueryClient {
  const client = cache();
  client.setQueryData(["attention"], {
    items: [
      item(),
      item({
        id: `conversation:${W}`,
        class: "decide",
        reason: "awaiting_answer",
        subject: { kind: "conversation", id: W, name: "Follow-up" },
      }),
    ],
    snoozed: [],
    sources: {},
  });
  client.setQueryData(INBOX_CLIPS_KEY, { items: [clip(), clip()] });
  return client;
}

describe("inbox page", () => {
  test("shows the heading, archive, kind icons in circles, groups by kind and the archive note", async () => {
    const markup = await show(<InboxPage permissions={PERMISSIONS} />, seeded());
    expect(markup).toContain(de("ibx.title"));
    expect(markup).toContain(de("ibx.archive"));
    expect(markup).toContain(de("ibx.kind.question"));
    expect(markup).toContain(de("ibx.kind.error"));
    expect(markup).toContain("heise.de · 2 Clips");
    expect(markup).toContain(de("ibx.together"));
    expect(markup).toContain("rounded-full");
    expect(markup).toContain(de("ibx.archiveNote"));
    expect(markup).toContain('type="checkbox"');
  });

  test("never loads without a read permission and speaks English", async () => {
    const client = cache();
    expect(await show(<InboxPage permissions={[]} />, client)).not.toContain(de("ibx.archive"));
    expect(client.getQueryCache().getAll()).toHaveLength(0);
    const english = await show(<InboxPage permissions={PERMISSIONS} />, seeded(), "en");
    expect(english).toContain("Inbox");
    expect(english).toContain("Questions");
  });
});

for (const locale of ["de", "en"] as const) {
  test(`Inbox renders the retirement sentence and badge in ${locale}`, async () => {
    const client = seeded();
    client.setQueryData(["attention"], {
      items: [
        item({
          id: "connector:retiring",
          kind: "connector",
          class: "decide",
          reason: "needs_update",
          subject: { kind: "connector", id: "retiring", name: "Vendor" },
        }),
      ],
      snoozed: [],
      sources: {},
    });
    const markup = await show(<InboxPage permissions={PERMISSIONS} />, client, locale);
    expect(markup).toContain("attention:connector:retiring");
    expect(markup).toContain(locale === "de" ? retirementGerman.undated : "Retiring soon.");
    expect(markup).toContain(
      locale === "de" ? retirementGerman.retiringBadge : "Retirement announced",
    );
    expect(markup).not.toContain(
      locale === "de" ? retirementGerman.genericUpdate : "needs an update",
    );
  });
}
