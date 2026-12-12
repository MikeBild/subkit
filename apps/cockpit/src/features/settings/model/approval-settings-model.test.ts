import { describe, expect, test } from "bun:test";
import { confirmedWorkflows, confirmPlaces, waitingHeldRuns } from "./approval-settings-model";

const READY = {
  state: "approved" as const,
  ready_for_new_run: true,
  authority_id: "a-1" as string | null,
  valid_from: "2026-12-01T08:00:00.000Z",
  workflow_version_id: "v-1",
  version: 3,
  valid_until: null,
  max_runs: null,
  remaining_runs: null,
};

const workflow = (
  id: string,
  prod: typeof READY | null,
  dev: typeof READY | null = null,
): Parameters<typeof confirmedWorkflows>[0][number] => ({
  id,
  name: `Workflow ${id}`,
  authority_environments: { prod, dev },
});

describe("confirmed workflows in settings", () => {
  test("lists only production approvals that admit a run, newest first", () => {
    const items = confirmedWorkflows([
      workflow("old", { ...READY, authority_id: "a-old", valid_from: "2026-11-01T00:00:00.000Z" }),
      workflow("revoked", { ...READY, state: "approved", ready_for_new_run: false }),
      workflow("dev-only", null, READY),
      workflow("new", { ...READY, authority_id: "a-new", valid_from: "2026-12-05T00:00:00.000Z" }),
      workflow("none", null),
    ]);
    expect(items).toEqual([
      {
        workflowId: "new",
        name: "Workflow new",
        authorityId: "a-new",
        version: 3,
        since: "2026-12-05T00:00:00.000Z",
      },
      {
        workflowId: "old",
        name: "Workflow old",
        authorityId: "a-old",
        version: 3,
        since: "2026-11-01T00:00:00.000Z",
      },
    ]);
  });

  test("an approval without a record to revoke is not offered", () => {
    expect(confirmedWorkflows([workflow("x", { ...READY, authority_id: null })])).toEqual([]);
  });
});

describe("held runs waiting in settings", () => {
  const run = (id: string, over: Partial<Parameters<typeof waitingHeldRuns>[0][number]> = {}) => ({
    id,
    source_kind: "saved" as const,
    execution_environment: "prod" as const,
    ...over,
  });

  test("keeps saved production runs that were not sent yet", () => {
    expect(
      waitingHeldRuns(
        [
          run("waiting"),
          run("sent"),
          run("probe", { source_kind: "draft" }),
          run("test", { execution_environment: "dev" }),
        ],
        new Set(["sent"]),
      ),
    ).toEqual(["waiting"]);
  });
});

describe("where you can confirm", () => {
  const me = "user-1";
  const identity = (user_id: string, platform: "telegram" | "slack" | "google_chat" | "teams") => ({
    user_id,
    platform,
    linked_at: "2026-12-02T09:00:00.000Z",
  });

  test("shows your own linked channels and offers the rest to connect", () => {
    expect(
      confirmPlaces(
        [identity(me, "slack"), identity("someone-else", "telegram"), identity(me, "google_chat")],
        me,
        ["telegram", "slack"],
      ),
    ).toEqual([
      { platform: "telegram", linkedAt: null },
      { platform: "slack", linkedAt: "2026-12-02T09:00:00.000Z" },
      { platform: "google_chat", linkedAt: "2026-12-02T09:00:00.000Z" },
    ]);
  });

  test("without readable links every offered channel stays unlinked", () => {
    expect(confirmPlaces(null, me, ["telegram"])).toEqual([
      { platform: "telegram", linkedAt: null },
    ]);
  });
});
