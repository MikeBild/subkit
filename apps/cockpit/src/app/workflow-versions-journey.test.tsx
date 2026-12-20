import { expect } from "bun:test";
import type { Locale } from "@/lib/i18n";
import { journeys, mount } from "./journey-fixtures";
import {
  ALL_PERMISSIONS,
  NOW,
  TENANT,
  USER,
  WORKFLOW,
  workflow,
} from "./workspace-journey-fixtures";

const isolated = journeys(import.meta.path);

const V1 = "66666666-6666-4666-8666-000000000001";
const V2 = "66666666-6666-4666-8666-000000000002";
const V3 = "66666666-6666-4666-8666-000000000003";
const AUTHORITY = "77777777-7777-4777-8777-777777777777";

function version(id: string, number: number, note: string | null) {
  return {
    id,
    workflow_id: WORKFLOW,
    version: number,
    note,
    created_at: NOW,
    dag: { name: workflow.name, steps: [] },
    invalid: false,
    author: { kind: "user", id: USER },
    checksum: `checksum-${number}`,
  };
}

const SCHEDULE = "88888888-8888-4888-8888-888888888888";

function authority(live: boolean) {
  return {
    id: AUTHORITY,
    workflow_id: WORKFLOW,
    workflow_version_id: V2,
    digest: "digest",
    eligible_for_repeated_runs: true,
    approval_carries_over: false,
    preparation_required: false,
    boundary_growth: [],
    suggested_bounds: { valid_from: NOW },
    execution_shape: { requests: [], iterations: [] },
    unavailable_steps: [],
    request_refusals: [],
    storage_refusals: [],
    schedules: [],
    manifest: {
      schema_version: 1,
      tenant_id: TENANT,
      workflow_id: WORKFLOW,
      workflow_version_id: V2,
      workflow_digest: "workflow",
      execution_environment: "prod",
      execution_options_digest: "options",
      effects: [],
      issues: [],
    },
    execution_environment: "prod",
    target_constraints: { targets: [] },
    valid_from: "2026-01-01T00:00:00.000Z",
    valid_until: null,
    max_runs: null,
    reserved_runs: 0,
    remaining_runs: null,
    created_by: USER,
    created_at: NOW,
    revoked_at: null,
    revoked_by: null,
    open_ended: true,
    inherited_from: null,
    superseded_by: null,
    active_version: live,
    ready_for_new_run: live,
    state: "approved",
  };
}

const schedule = {
  id: SCHEDULE,
  workflow_id: WORKFLOW,
  admission_hold: null,
  input_error: null,
  workflow_slug: workflow.slug,
  workflow_name: workflow.name,
  prepared_version_id: null,
  cron: "0 7 * * *",
  timezone: "Europe/Berlin",
  execution_mode: "prod",
  paused: false,
  auto_pause: null,
  input: null,
  created_at: NOW,
  updated_at: NOW,
};

function scenario() {
  let restored = false;
  const history = () =>
    restored
      ? [
          version(V3, 3, "restored from v1"),
          version(V2, 2, "Send the invite"),
          version(V1, 1, null),
        ]
      : [version(V2, 2, "Send the invite"), version(V1, 1, null)];
  const record = () => ({
    ...workflow,
    operating_status: "ready",
    current_version_id: restored ? V3 : V2,
    draft_version_id: null,
    current_version: restored ? 3 : 2,
    definition: { name: workflow.name, steps: [] },
  });
  const routes = {
    [`/v1/workflows/${WORKFLOW}`]: record,
    [`/v1/workflows/${WORKFLOW}/history`]: () => ({ items: history(), total: history().length }),
    [`POST /v1/workflows/${WORKFLOW}/restore/1`]: () => {
      restored = true;
      return record();
    },
    [`/v1/workflows/${WORKFLOW}/execution-authorities`]: () => ({
      items: [authority(!restored)],
      next_cursor: null,
    }),
    "/v1/schedules": () => ({ schedules: [schedule], total: 1 }),
    [`/v1/workflows/${WORKFLOW}/diagnosis`]: () => ({
      workflow_id: WORKFLOW,
      workflow_version_id: restored ? V3 : V2,
      environment: "prod",
      is_current: true,
      diagnoses: [],
    }),
    [`/v1/workflows/${WORKFLOW}/automation-status`]: () => ({
      schedules: [
        {
          schedule_id: SCHEDULE,
          state: restored ? "approval_required" : "authorized",
          cron: schedule.cron,
          timezone: schedule.timezone,
          environment: "prod",
          next_run_at: null,
        },
      ],
      inbound_hooks: [],
    }),
  };
  return { routes };
}

async function restoreOlderVersion(locale: Locale) {
  const flow = scenario();
  const app = await mount(`/workflows/${WORKFLOW}`, {
    locale,
    permissions: ALL_PERMISSIONS,
    routes: flow.routes,
  });
  app.at(`/workflows/${WORKFLOW}`);
  expect(app.find("workflow-detail")).not.toBeNull();
  const automation = () => app.find("workflow-automation")?.getAttribute("data-state");
  expect(automation()).toBe("approved");

  await app.click("workflow-versions-toggle");
  expect(app.find("workflow-versions")?.textContent).toContain(
    app.t("workflowVersions.state.current"),
  );
  await app.click("workflow-versions-row-link-1");
  expect(app.find("workflow-version-title")?.textContent).toBe(`${workflow.name} · v1`);
  expect(app.find("workflow-version-hint")?.textContent).toBe(
    app.t("workflowVersions.restoreHint", { next: "v3", newest: "v2" }),
  );

  await app.click("workflow-version-restore");
  expect(app.seen).toContain(`POST /v1/workflows/${WORKFLOW}/restore/1`);
  expect(app.find("workflow-version-sheet")).toBeNull();
  expect(app.text()).toContain(app.t("workflowVersions.restored", { from: "v1", next: "v3" }));
  const versions = app.find("workflow-versions")?.textContent ?? "";
  expect(versions).toContain(app.t("workflowVersions.restoredFrom", { version: "v1" }));
  expect(versions).toContain("v3");
  expect(automation()).toBe("grant");
  app.at(`/workflows/${WORKFLOW}`);
  expect(app.missingKeys()).toEqual([]);
}

isolated("Workflow versions (de) › restoring an older version asks for approval again", () =>
  restoreOlderVersion("de"),
);

isolated("Workflow versions (en) › restoring an older version asks for approval again", () =>
  restoreOlderVersion("en"),
);

isolated("Workflow detail › the form opens the full workflow page", async () => {
  const app = await mount(`/workflows/${WORKFLOW}`, {
    permissions: ALL_PERMISSIONS,
    routes: scenario().routes,
  });
  expect(app.find("workflow-detail")).not.toBeNull();
  await app.clickText(app.t("wfc.form"));
  app.at(`/workflows/${WORKFLOW}`);
  expect(app.dom.window.location.search).toBe("?edit=1");
  expect(app.find("detail-workflows")).not.toBeNull();
  expect(app.find("workflow-detail")).toBeNull();
});

function grantPreview(environment: string, prodPossible: boolean) {
  return {
    workflow_id: WORKFLOW,
    workflow_version_id: V1,
    execution_environment: environment,
    digest: "digest",
    eligible_for_repeated_runs: true,
    approval_carries_over: false,
    preparation_required: false,
    boundary_growth: [],
    suggested_bounds: { valid_from: NOW },
    execution_shape: { requests: [], iterations: [] },
    unavailable_steps: [],
    request_refusals: [],
    storage_refusals: [],
    schedules: [],
    manifest: {
      schema_version: 1,
      tenant_id: TENANT,
      workflow_id: WORKFLOW,
      workflow_version_id: V1,
      workflow_digest: "workflow",
      execution_environment: environment,
      execution_options_digest: "options",
      effects: [],
      issues: [],
    },
    environments: {
      dev: { possible: true, reasons: [] },
      prod: prodPossible
        ? { possible: true, reasons: [] }
        : { possible: false, reasons: [{ code: "connector_missing" }] },
    },
    recommended_environment: { environment: "dev", reason: "started_manually" },
  };
}

async function firstGrantPreview(prodPossible: boolean) {
  const app = await mount(`/workflows/${WORKFLOW}`, {
    locale: "en",
    permissions: ALL_PERMISSIONS,
    routes: {
      [`/v1/workflows/${WORKFLOW}`]: () => ({
        ...workflow,
        operating_status: "approval_required",
        current_version_id: V1,
        draft_version_id: null,
        current_version: 1,
        definition: { name: workflow.name, steps: [] },
      }),
      [`/v1/workflows/${WORKFLOW}/history`]: () => ({ items: [version(V1, 1, null)], total: 1 }),
      [`/v1/workflows/${WORKFLOW}/execution-authorities`]: () => ({ items: [], next_cursor: null }),
      "/v1/schedules": () => ({ schedules: [], total: 0 }),
      "/v1/identity/me/setup": () => ({ default_environment: "dev" }),
      [`/v1/workflows/${WORKFLOW}/versions/${V1}/authority-preview`]: (url: URL) =>
        grantPreview(url.searchParams.get("environment") ?? "dev", prodPossible),
      [`/v1/workflows/${WORKFLOW}/diagnosis`]: () => ({
        workflow_id: WORKFLOW,
        workflow_version_id: V1,
        environment: "dev",
        is_current: true,
        diagnoses: [],
      }),
      [`/v1/workflows/${WORKFLOW}/automation-status`]: () => ({ schedules: [], inbound_hooks: [] }),
    },
  });
  app.at(`/workflows/${WORKFLOW}`);
  await app.click("workflow-run-open");
  const beforeApproval = app.seen.length;
  await app.click("workflow-run-request-approval");
  expect(app.find("authority-grant-dialog")).not.toBeNull();
  const previews = app.seen
    .slice(beforeApproval)
    .filter((entry) =>
      entry.startsWith(`GET /v1/workflows/${WORKFLOW}/versions/${V1}/authority-preview`),
    );
  return { app, previews };
}

isolated("Workflow page › a first grant opens on production when dev is recommended", async () => {
  const { previews } = await firstGrantPreview(true);
  expect(previews.at(-1)).toContain("environment=prod");
});

isolated(
  "Workflow page › a first grant stays blocked when only the test environment is available",
  async () => {
    const { app, previews } = await firstGrantPreview(false);
    expect(previews.at(-1)).toContain("environment=prod");
    expect(previews.some((request) => request.includes("environment=dev"))).toBe(false);
    expect(app.find("authority-decision-blocked")).not.toBeNull();
    expect(app.find("authority-grant-confirm")).toBeNull();
  },
);

const SUMMARY_STEP = {
  id: "summary",
  kind: "transform",
  language: "javascript",
  expression: "({units: 7})",
};

async function firstDraftReview(
  personalDefault: "dev" | "prod",
  permissions: readonly string[] = ALL_PERMISSIONS,
) {
  const app = await mount(`/workflows/${WORKFLOW}`, {
    locale: "en",
    permissions,
    routes: {
      [`/v1/workflows/${WORKFLOW}`]: () => ({
        ...workflow,
        lifecycle: "draft",
        operating_status: "approval_required",
        current_version_id: null,
        draft_version_id: V1,
        current_version: null,
        definition: { name: workflow.name, steps: [SUMMARY_STEP] },
      }),
      [`/v1/workflows/${WORKFLOW}/history`]: () => ({ items: [version(V1, 1, null)], total: 1 }),
      [`/v1/workflows/${WORKFLOW}/draft`]: () => ({
        workflow_id: WORKFLOW,
        version_id: V1,
        definition: { name: workflow.name, steps: [SUMMARY_STEP] },
      }),
      [`/v1/workflows/${WORKFLOW}/execution-authorities`]: () => ({ items: [], next_cursor: null }),
      "/v1/schedules": () => ({ schedules: [], total: 0 }),
      "/v1/identity/me/setup": () => ({ default_environment: personalDefault }),
      [`/v1/workflows/${WORKFLOW}/versions/${V1}/authority-preview`]: (url: URL) => ({
        ...grantPreview(url.searchParams.get("environment") ?? "dev", true),
        recommended_environment: { environment: "prod", reason: "started_manually" },
      }),
      [`/v1/workflows/${WORKFLOW}/diagnosis`]: (url: URL) => ({
        workflow_id: WORKFLOW,
        workflow_version_id: V1,
        environment: url.searchParams.get("environment") ?? "dev",
        is_current: true,
        diagnoses: [],
      }),
      [`/v1/workflows/${WORKFLOW}/automation-status`]: () => ({ schedules: [], inbound_hooks: [] }),
    },
  });
  app.at(`/workflows/${WORKFLOW}`);
  const preview = `GET /v1/workflows/${WORKFLOW}/versions/${V1}/authority-preview`;
  const [probe, ...panelPreviews] = app.seen.filter((entry) => entry.startsWith(preview));
  const diagnoses = app.seen.filter((entry) =>
    entry.startsWith(`GET /v1/workflows/${WORKFLOW}/diagnosis`),
  );
  const before = app.seen.length;
  await app.click("workflow-automation-action");
  expect(app.find("authority-grant-dialog")).not.toBeNull();
  const dialogPreviews = app.seen.slice(before).filter((entry) => entry.startsWith(preview));
  return { app, probe, panelPreviews, diagnoses, dialogPreviews };
}

for (const personalDefault of ["dev", "prod"] as const)
  isolated(
    `Workflow page › bug #1626: the first approval of a draft opens in production for personal default ${personalDefault}`,
    async () => {
      const review = await firstDraftReview(personalDefault);
      expect(review.probe).toContain("environment=dev");
      expect(review.diagnoses.length).toBeGreaterThan(0);
      for (const request of [
        ...review.diagnoses,
        ...review.panelPreviews,
        ...review.dialogPreviews,
      ])
        expect(request).toContain("environment=prod");
      expect(review.dialogPreviews.length).toBeGreaterThan(0);
      expect(review.app.find("authority-environment")).toBeNull();
    },
  );

const MEMBER_PERMISSIONS = ALL_PERMISSIONS.filter((name) => !name.startsWith("stats:read"));
const statsRequests = (seen: readonly string[]) =>
  seen.filter((entry) => entry.startsWith("GET /v1/stats/"));

isolated(
  "Workflow page › bug #1626: a member without stats:read reviews the first draft in production without a forbidden statistics request",
  async () => {
    const review = await firstDraftReview("prod", MEMBER_PERMISSIONS);
    expect(statsRequests(review.app.seen)).toEqual([]);
    for (const request of [...review.panelPreviews, ...review.dialogPreviews])
      expect(request).toContain("environment=prod");
    expect(review.dialogPreviews.length).toBeGreaterThan(0);
    expect(review.app.find("workflow-detail")).not.toBeNull();
  },
);

isolated(
  "Workflow page › bug #1626: a workspace administrator still loads the run statistics of the draft",
  async () => {
    const review = await firstDraftReview("dev");
    expect(statsRequests(review.app.seen).length).toBeGreaterThan(0);
  },
);

isolated(
  "Workflows › bug #1626: a member without stats:read lists the workflows without a forbidden statistics request",
  async () => {
    const member = await mount("/workflows", { locale: "en", permissions: MEMBER_PERMISSIONS });
    expect(member.find("workflows-page")).not.toBeNull();
    expect(
      member.dom.window.document.querySelector('[data-slot="collection-skeleton"]'),
    ).toBeNull();
    expect(statsRequests(member.seen)).toEqual([]);
  },
);

isolated(
  "Workflows › bug #1626: a workspace administrator still loads the run statistics of the list",
  async () => {
    const admin = await mount("/workflows", { locale: "en", permissions: ALL_PERMISSIONS });
    expect(admin.find("workflows-page")).not.toBeNull();
    expect(statsRequests(admin.seen).length).toBeGreaterThan(0);
  },
);
