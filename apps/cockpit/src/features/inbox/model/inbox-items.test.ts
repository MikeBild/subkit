import { expect, test } from "bun:test";
import { item, NOW } from "@/features/overview/model/overview-model-fixtures";
import { formatDate, translate } from "@/lib/i18n";
import { retirementGerman } from "@/lib/i18n/retirement-test-fixtures";
import { answerConversation, attentionInboxItem } from "./inbox-items";

for (const locale of ["en", "de"] as const) {
  for (const scenario of [
    {
      name: "soon",
      class: "decide",
      deadline: "2026-10-08T00:00:00Z",
      kind: "approval",
      en: "Retires on Oct 8, 2026 – update now.",
      de: retirementGerman.soonOctober,
    },
    {
      name: "past",
      class: "failing",
      deadline: "2026-09-27T00:00:00Z",
      kind: "error",
      en: "Unavailable since Sep 27, 2026.",
      de: retirementGerman.pastSeptember,
    },
    {
      name: "undated",
      class: "decide",
      deadline: null,
      kind: "approval",
      en: "Retiring soon.",
      de: retirementGerman.undated,
    },
  ] as const) {
    test(`bug #1189: Inbox shows ${scenario.name} retirement in ${locale}`, () => {
      const source = item({
        id: "connector:c1",
        kind: "connector",
        subject: { kind: "connector", id: "c1", name: "Vendor" },
        reason: "needs_update",
        class: scenario.class,
        deadline: scenario.deadline,
      });
      const result = attentionInboxItem(
        source,
        (key, values) => translate(locale, key, values),
        NOW,
        (value) => formatDate(locale, value),
      );
      expect(result).toMatchObject({
        id: "attention:connector:c1",
        title: "Vendor",
        detail: scenario[locale],
        kind: scenario.kind,
        source: { type: "attention", item: source },
        action: null,
      });
      expect(result.status).toEqual({
        label: translate(
          locale,
          scenario.name === "past"
            ? "connectors.healthState.needsUpdate"
            : "connectors.healthState.retiring",
        ),
        tone: scenario.name === "past" ? "danger" : "warning",
      });
    });
  }
}

test("other Inbox errors retain their sentence and have no retirement badge", () => {
  const source = item({
    kind: "connector",
    reason: "failing",
    subject: { kind: "connector", id: "c1", name: "Vendor" },
  });
  const result = attentionInboxItem(source, (key, values) => translate("en", key, values), NOW);
  expect(result.kind).toBe("error");
  expect(result.detail).not.toContain("Retir");
  expect(result.status).toBeUndefined();
  expect(result.source).toEqual({ type: "attention", item: source });
});

test("retirement preserves the API connector action", () => {
  const source = item({
    id: "connector:c1",
    kind: "connector",
    reason: "needs_update",
    class: "decide",
    subject: { kind: "connector", id: "c1", name: "Vendor" },
    actions: [
      {
        verb: "open",
        href: "/cockpit/connectors/c1",
        primary: true,
        permission: "connectors:write",
      },
    ],
  });
  const result = attentionInboxItem(source, (key, values) => translate("en", key, values), NOW);
  expect(result.action?.href).toBe("/cockpit/connectors/c1");
  expect(result.source).toEqual({ type: "attention", item: source });
});

for (const locale of ["en", "de"] as const) {
  test(`bug #1189: a gone endpoint without Sunset is not retiring soon in ${locale}`, () => {
    const source = item({
      id: "connector:c1",
      kind: "connector",
      subject: { kind: "connector", id: "c1", name: "Vendor" },
      reason: "needs_update",
      class: "failing",
      severity: "urgent",
      deadline: null,
    });
    const result = attentionInboxItem(source, (key, values) => translate(locale, key, values), NOW);
    expect(result.kind).toBe("error");
    expect(result.detail).toContain(
      locale === "en" ? "needs an update" : retirementGerman.genericUpdate,
    );
    expect(result.status).toEqual({
      label: locale === "en" ? "Endpoint gone" : retirementGerman.expiredBadge,
      tone: "danger",
    });
    expect(result.source).toEqual({ type: "attention", item: source });
  });
}

for (const locale of ["en", "de"] as const) {
  test(`bug #1189: a gone endpoint with a future Sunset does not claim a future outage start in ${locale}`, () => {
    const source = item({
      id: "connector:c1",
      kind: "connector",
      subject: { kind: "connector", id: "c1", name: "Vendor" },
      reason: "needs_update",
      class: "failing",
      severity: "urgent",
      deadline: "2027-01-08T00:00:00Z",
    });
    const result = attentionInboxItem(
      source,
      (key, values) => translate(locale, key, values),
      Date.parse("2026-12-08T00:00:00Z"),
      (value) => formatDate(locale, value),
    );
    expect(result.kind).toBe("error");
    expect(result.detail).toContain(
      locale === "en" ? "needs an update" : retirementGerman.genericUpdate,
    );
    expect(result.status).toEqual({
      label: locale === "en" ? "Endpoint gone" : retirementGerman.expiredBadge,
      tone: "danger",
    });
    expect(result.source).toEqual({ type: "attention", item: source });
  });
}

for (const locale of ["en", "de"] as const) {
  test(`bug #1329: due reason precedes any long source name in ${locale}`, () => {
    const name = "North depot checklist — ".repeat(10);
    const source = item({
      id: "knowledge_review:source-1",
      kind: "knowledge_review",
      class: "decide",
      reason: "knowledge_review_due",
      subject: { kind: "knowledge", id: "source-1", name },
      counts: { knowledge_reviews: 1 },
      actions: [
        {
          verb: "review",
          href: "/cockpit/knowledge/source-1",
          primary: true,
          permission: "knowledge:read",
        },
      ],
    });
    const result = attentionInboxItem(source, (key, values) => translate(locale, key, values), NOW);
    expect(
      result.detail?.startsWith(translate(locale, "overview.short.knowledge_review_due")),
    ).toBe(true);
    expect(result.detail).not.toContain(name);
    expect(result.title).toBe(name);
    expect(result.action?.href).toBe("/cockpit/knowledge/source-1");
    expect(result.action?.label).toBe(translate(locale, "overview.action.reviewKnowledge"));
  });
}

test("a task question opens its answer in the Inbox, other entries keep their link", () => {
  const conversation = "018f4b4a-6d33-7b3a-9c2d-0000000000c1";
  const action = (href: string) => ({
    verb: "answer" as const,
    href,
    primary: true,
    permission: "conversation:write",
  });
  const asking = item({
    id: "task:t1",
    kind: "task",
    subject: { kind: "task", id: "t1", name: "Weekly report" },
    reason: "awaiting_answer",
    actions: [action(`/chat/${conversation}`)],
  });
  expect(answerConversation(asking)).toBe(conversation);
  expect(answerConversation({ ...asking, actions: [action("/tasks/t1")] })).toBeNull();
  expect(answerConversation({ ...asking, reason: "task_run_failed" })).toBeNull();
  expect(answerConversation({ ...asking, kind: "conversation" })).toBeNull();
});
