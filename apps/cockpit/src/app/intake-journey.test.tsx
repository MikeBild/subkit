import { expect } from "bun:test";
import type { Locale } from "@/lib/i18n";
import { type Journey, journeys, mount } from "./journey-fixtures";
import {
  ALL_PERMISSIONS,
  attentionItem,
  attentionWith,
  INTAKE,
  intakeEntry,
  NOW,
} from "./workspace-journey-fixtures";

const isolated = journeys(import.meta.path);
const PROPOSAL = "66666666-6666-4666-8666-666666666666";
const SOURCE = "77777777-7777-4777-8777-777777777777";

function inbox() {
  let confirmed = false;
  const proposal = () => ({
    id: PROPOSAL,
    tenant_id: intakeEntry.tenant_id,
    status: confirmed ? "confirmed" : "draft",
    current_revision: 1,
    confirmed_revision: confirmed ? 1 : null,
    confirmed_target_kind: confirmed ? "knowledge" : null,
    confirmed_target_id: confirmed ? SOURCE : null,
    rejected_at: null,
    stale_reason: null,
    created_at: NOW,
    updated_at: NOW,
    revision: {
      revision: 1,
      digest: "digest-1",
      title: "Order number rules",
      body: "Every delivery note carries an order number.",
      target: { name: "Delivery handbook", category: "operations" },
      items: [{ id: INTAKE, version: 1, title: intakeEntry.title, source_url: null }],
      created_at: NOW,
    },
  });
  const entry = () =>
    confirmed
      ? {
          ...intakeEntry,
          state: "admitted",
          version: 2,
          admitted_target_kind: "knowledge",
          admitted_target_id: SOURCE,
        }
      : intakeEntry;
  const routes = {
    "/v1/attention": () =>
      attentionWith(
        confirmed
          ? []
          : [
              attentionItem({
                id: "intake",
                kind: "intake",
                subject: null,
                reason: "intake_collected",
                counts: { intake: 1, intake_by_category: { operations: 1 } },
                actions: [
                  {
                    verb: "review",
                    href: "/cockpit/intake?category=all",
                    primary: true,
                    permission: "intake:read",
                  },
                ],
              }),
            ],
      ),
    "/v1/intake/items": () => ({ items: [entry()] }),
    [`/v1/intake/items/${INTAKE}`]: () => entry(),
    "/v1/intake/proposals": () => ({ items: [proposal()] }),
    [`POST /v1/intake/proposals/${PROPOSAL}/confirm`]: () => {
      confirmed = true;
      return proposal();
    },
    [`/v1/knowledge-sources/${SOURCE}`]: () => ({
      id: SOURCE,
      name: "Delivery handbook",
      slug: "delivery-handbook",
      category: "operations",
    }),
  };
  return routes;
}

const openCount = (app: Journey) =>
  app.dom.window.document.querySelector('[data-slot="collection-page"] h1 span')?.textContent;

async function acceptFromInbox(locale: Locale) {
  const app = await mount("/intake", { locale, permissions: ALL_PERMISSIONS, routes: inbox() });
  app.at("/intake");
  expect(app.find("nav-intake-count")?.textContent).toBe("1");
  expect(openCount(app)).toBe("1");
  await app.clickText(intakeEntry.title);
  app.at(`/intake/${INTAKE}`);
  expect(app.text()).toContain(intakeEntry.title);
  const confirm = app.find(`intake-proposal-${PROPOSAL}-confirm`);
  expect(confirm?.textContent).toBe(app.t("intake.proposal.confirm"));
  await app.click(`intake-proposal-${PROPOSAL}-confirm`);
  expect(app.find(`intake-proposal-${PROPOSAL}-confirm-dialog`)).not.toBeNull();
  await app.click(`intake-proposal-${PROPOSAL}-confirm-dialog-confirm`);
  const posted = app.seen.filter((call) => call.startsWith("POST "));
  expect(posted).toEqual([`POST /v1/intake/proposals/${PROPOSAL}/confirm`]);
  expect(app.find(`intake-proposal-${PROPOSAL}-confirm`)).toBeNull();
  expect(app.find("nav-intake-count")).toBeNull();
  expect(app.text()).toContain(app.t("kn.inbox.strip.acceptedSource"));
  await app.back();
  app.at("/intake");
  expect(app.find("nav-intake-count")).toBeNull();
  expect(openCount(app)).toBe("0");
  expect(app.byText(intakeEntry.title)).toBeNull();
  expect(app.missingKeys()).toEqual([]);
}

isolated("Inbox (de) › accepting a reviewed entry clears the counter", async () => {
  await acceptFromInbox("de");
});

isolated("Inbox (en) › accepting a reviewed entry clears the counter", async () => {
  await acceptFromInbox("en");
});

async function addFirstNote(locale: Locale) {
  const note = { ...intakeEntry, title: "Loading bay", body: "Dock 4 is closed." };
  const sent: Record<string, unknown>[] = [];
  const app = await mount("/intake", {
    locale,
    permissions: ALL_PERMISSIONS,
    routes: {
      "/v1/attention": () => attentionWith([]),
      "POST /v1/intake/items": (_url, init) => {
        sent.push(JSON.parse(String(init?.body)));
        return note;
      },
      "/v1/intake/items": () => ({ items: sent.length ? [note] : [] }),
      "/v1/intake/proposals": () => ({ items: [] }),
      "/v1/intake/categories": () => ({ categories: [{ category: "operations", count: 1 }] }),
      "/v1/intake/default-category": () => ({ category: "operations" }),
    },
  });
  expect(app.find("inbox-add")?.textContent).toBe(app.t("ibx.add"));
  expect(app.find("inbox-add-note")?.textContent).toBe(app.t("ibx.addNote"));
  await app.click("inbox-add-note");
  await app.fillElement(
    app.dom.window.document.getElementById("intake-add-title") as HTMLElement,
    note.title,
  );
  await app.fillElement(
    app.dom.window.document.getElementById("intake-add-body") as HTMLElement,
    note.body,
  );
  await app.click("intake-add-submit");
  expect(sent).toMatchObject([{ title: note.title, body: note.body, category: "operations" }]);
  expect(app.find("intake-add-dialog")).toBeNull();
  app.at("/intake");
  expect(app.text()).toContain(note.title);
  expect(app.find("inbox-add-note")).toBeNull();
  expect(app.find("inbox-add")).not.toBeNull();
  expect(app.missingKeys()).toEqual([]);
}

isolated("Inbox (de) › a note added to the empty Inbox appears in it", async () => {
  await addFirstNote("de");
});

isolated("Inbox (en) › a note added to the empty Inbox appears in it", async () => {
  await addFirstNote("en");
});

isolated("Inbox › someone who may only read gets no control to add a note", async () => {
  const app = await mount("/intake", {
    locale: "en",
    permissions: ["intake:read"],
    routes: { "/v1/intake/items": () => ({ items: [] }) },
  });
  expect(app.find("inbox-add")).toBeNull();
  expect(app.find("inbox-add-note")).toBeNull();
});
