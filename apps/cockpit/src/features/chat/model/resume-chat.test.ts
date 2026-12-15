import { describe, expect, test } from "bun:test";
import { ownConversationsAboutWorkflowQuery } from "@/api/client";
import { chatNewHref } from "@/app/links";
import {
  chatEntry,
  draftFor,
  draftSeedFor,
  isOpenConversation,
  openConversationFor,
} from "./resume-chat";

const WORKFLOW = "11111111-1111-4111-8111-111111111111";
const OTHER_WORKFLOW = "22222222-2222-4222-8222-222222222222";
const ME = "33333333-3333-4333-8333-333333333333";
const SOMEONE = "44444444-4444-4444-8444-444444444444";

function conversation(
  id: string,
  overrides: Partial<{
    status: string;
    owner_id: string | null;
    target_workflow_id: string | null;
    hidden: boolean;
  }> = {},
) {
  return {
    id,
    status: "active",
    owner_id: ME,
    target_workflow_id: WORKFLOW,
    ...overrides,
  };
}

describe("open conversation lookup", () => {
  test("only active and awaiting_input conversations count as open", () => {
    expect(isOpenConversation("active")).toBe(true);
    expect(isOpenConversation("awaiting_input")).toBe(true);
    expect(isOpenConversation("committed")).toBe(false);
    expect(isOpenConversation("abandoned")).toBe(false);
  });

  test("picks the first open conversation the caller owns about the workflow", () => {
    const items = [
      conversation("committed", { status: "committed" }),
      conversation("foreign", { owner_id: SOMEONE }),
      conversation("other-workflow", { target_workflow_id: OTHER_WORKFLOW }),
      conversation("hidden", { hidden: true }),
      conversation("waiting", { status: "awaiting_input" }),
      conversation("later"),
    ];
    expect(openConversationFor(items, { workflowId: WORKFLOW, userId: ME })?.id).toBe("waiting");
  });

  test("finds nothing when no conversation is open", () => {
    const items = [conversation("done", { status: "abandoned" })];
    expect(openConversationFor(items, { workflowId: WORKFLOW, userId: ME })).toBeNull();
    expect(openConversationFor([], { workflowId: WORKFLOW, userId: ME })).toBeNull();
  });

  test("asks the engine for the caller's own conversations about the workflow", () => {
    const query = ownConversationsAboutWorkflowQuery(WORKFLOW);
    expect(query.get("owner")).toBe("me");
    expect(query.get("owner_kind")).toBe("user");
    expect(query.get("target_workflow_id")).toBe(WORKFLOW);
    expect(query.get("task_runs")).toBe("exclude");
    expect(query.get("hidden")).toBe("exclude");
    expect(query.get("sort")).toBe("updated_at");
    expect(query.get("order")).toBe("desc");
    expect(query.get("limit")).toBe("20");
  });
});

describe("chat entry", () => {
  const fresh = `/chat/new?workflow_id=${WORKFLOW}`;

  test("continues the open conversation and keeps a new chat as the second choice", () => {
    expect(chatEntry("abc", fresh)).toEqual({ href: "/chat/abc", newChatHref: fresh });
  });

  test("the prepared prompt goes along as a draft for the continued conversation", () => {
    const seeded = chatNewHref({ prompt: "Fix the subject line", workflowId: WORKFLOW });
    expect(chatEntry("abc", seeded)).toEqual({
      href: "/chat/abc?draft=Fix+the+subject+line",
      newChatHref: seeded,
    });
  });

  test("starts a new chat when nothing is open", () => {
    expect(chatEntry(null, fresh)).toEqual({ href: fresh, newChatHref: null });
    expect(chatEntry(undefined, fresh)).toEqual({ href: fresh, newChatHref: null });
  });
});

describe("draft for a continued conversation", () => {
  test("is kept for the conversation it was prepared for", () => {
    const seed = draftSeedFor({ kind: "existing", id: "abc" }, "  Fix it  ");
    expect(seed).toEqual({ conversationId: "abc", text: "Fix it" });
    expect(draftFor({ kind: "existing", id: "abc" }, seed)).toBe("Fix it");
  });

  test("never follows the person into another conversation or a new chat", () => {
    const seed = draftSeedFor({ kind: "existing", id: "abc" }, "Fix it");
    expect(draftFor({ kind: "existing", id: "other" }, seed)).toBe("");
    expect(draftFor({ kind: "new" }, seed)).toBe("");
    expect(draftFor({ kind: "automatic" }, seed)).toBe("");
  });

  test("is empty without text or outside an existing conversation", () => {
    expect(draftSeedFor({ kind: "existing", id: "abc" }, "   ")).toBeNull();
    expect(draftSeedFor({ kind: "new" }, "Fix it")).toBeNull();
    expect(draftSeedFor({ kind: "automatic" }, "Fix it")).toBeNull();
    expect(draftFor({ kind: "existing", id: "abc" }, null)).toBe("");
  });
});
