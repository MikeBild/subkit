import { describe, expect, test } from "bun:test";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { render } from "@/components/cockpit/patterns/test-utils";
import { CATALOGS } from "@/lib/i18n";
import { ConfirmedWorkflows, HeldRuns } from "./settings-approvals";

const PROD = {
  state: "approved",
  ready_for_new_run: true,
  authority_id: "11111111-1111-4111-8111-111111111111",
  valid_from: "2026-12-01T08:00:00.000Z",
  workflow_version_id: "v-2",
  version: 2,
  valid_until: null,
  max_runs: null,
  remaining_runs: null,
};

function withData(seed: (client: QueryClient) => void, node: ReactNode, locale: "de" | "en") {
  const client = new QueryClient();
  seed(client);
  return render(<QueryClientProvider client={client}>{node}</QueryClientProvider>, locale);
}

describe("confirmed workflows in settings", () => {
  test("names each confirmed workflow with its version, since when, and a revoke button", () => {
    const html = withData(
      (client) =>
        client.setQueryData(["settings-approvals", "confirmed"], {
          items: [
            {
              id: "w-1",
              name: "Save notes",
              authority_environments: { prod: PROD, dev: null },
            },
            { id: "w-2", name: "Draft", authority_environments: { prod: null, dev: null } },
          ],
        }),
      <ConfirmedWorkflows />,
      "en",
    );
    expect(html).toContain("Confirmed workflows");
    expect(html).toContain("Save notes");
    expect(html).not.toContain("Draft");
    expect(html).toContain("Version 2 · confirmed since");
    expect(html).toContain("Applies until revoked");
    expect(html).toContain('data-testid="settings-confirmed-revoke"');
    expect(html).toContain(">Revoke<");
  });

  test("says so when nothing is confirmed yet", () => {
    const html = withData(
      (client) => client.setQueryData(["settings-approvals", "confirmed"], { items: [] }),
      <ConfirmedWorkflows />,
      "en",
    );
    expect(html).toContain("No confirmed workflows yet.");
  });
});

describe("held runs in settings", () => {
  const run = (id: string, workflow_name: string) => ({
    id,
    workflow_name,
    source_kind: "saved",
    execution_environment: "prod",
    created_at: "2026-12-03T10:00:00.000Z",
    finished_at: "2026-12-03T10:00:05.000Z",
  });

  test("lists runs that wait to be sent and links each to its run", () => {
    const html = withData(
      (client) => {
        client.setQueryData(["settings-approvals", "held"], {
          items: [run("r-wait", "Save notes"), run("r-sent", "Send report")],
        });
        client.setQueryData(["settings-approvals", "held", "released", "r-wait"], { items: [] });
        client.setQueryData(["settings-approvals", "held", "released", "r-sent"], {
          items: [{ id: "child" }],
        });
      },
      <HeldRuns />,
      "en",
    );
    expect(html).toContain("Held runs");
    expect(html).toContain("Save notes");
    expect(html).not.toContain("Send report");
    expect(html).toContain("/runs/r-wait");
    expect(html).toContain("Open run");
  });
});

describe("revoking a confirmed workflow in settings", () => {
  test("says new runs are held until the version is confirmed again, not refused", () => {
    const en = CATALOGS.en["approvalSettings.confirmed.revokeConsequence"];
    const de = CATALOGS.de["approvalSettings.confirmed.revokeConsequence"];
    expect(en).toContain("write nothing and wait");
    expect(en).not.toContain("refused");
    expect(de).not.toBe(CATALOGS.de["workflowApprovals.revokeConsequence"]);
  });
});
