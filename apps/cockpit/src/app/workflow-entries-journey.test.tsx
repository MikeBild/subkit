import { expect } from "bun:test";
import { de as ui } from "@ui/i18n/de";
import { RUNS_FILTER_PARAMS } from "@/features/runs/model";
import { conversationRecord } from "./conversation-journey-fixtures";
import { type Journey, journeys, mount } from "./journey-fixtures";
import {
  ALL_PERMISSIONS,
  BASE_PERMISSIONS,
  USER,
  WORKFLOW,
  workflow,
} from "./workspace-journey-fixtures";

const isolated = journeys(import.meta.path);

const params = (app: Journey) => new URLSearchParams(app.dom.window.location.search);

isolated("Runs › the workflows header opens all runs over the list", async () => {
  const app = await mount("/workflows", { permissions: BASE_PERMISSIONS });
  expect(app.find("resource-runs")).toBeNull();
  await app.clickText(app.t("runs.all"));
  app.at("/workflows");
  expect(params(app).get("runs")).toBe("all");
  expect(app.find("resource-runs")).not.toBeNull();
  expect(app.find("workflows-page")).not.toBeNull();
});

isolated("Runs › the run history shows all runs of the workflow over its detail", async () => {
  const app = await mount(`/workflows/${WORKFLOW}`, { permissions: BASE_PERMISSIONS });
  expect(app.find("workflow-detail")).not.toBeNull();
  await app.clickText(ui.runs.showAll);
  app.at(`/workflows/${WORKFLOW}`);
  expect(params(app).get("runs")).toBe("all");
  expect(params(app).get(RUNS_FILTER_PARAMS.workflowId)).toBe(WORKFLOW);
  expect(app.find("resource-runs")).not.toBeNull();
  expect(app.find("workflow-detail")).not.toBeNull();
  expect(app.find("detail-workflows")).toBeNull();
});

isolated("Runs › the command palette opens all runs over the current page", async () => {
  const app = await mount("/workflows", { permissions: BASE_PERMISSIONS });
  await app.click("shell-search");
  const label = app.t("runs.all");
  const option = [...app.dom.window.document.querySelectorAll<HTMLElement>("[role=option]")].find(
    (element) => element.textContent?.includes(label),
  );
  if (!option) throw new Error("the palette offers no entry for all runs");
  await app.pressElement(option);
  app.at("/workflows");
  expect(params(app).get("runs")).toBe("all");
  expect(app.find("resource-runs")).not.toBeNull();
});

isolated("Runs › without execution:read the list offers no entry to all runs", async () => {
  const app = await mount("/workflows", { permissions: ["workflow:read"] });
  expect(app.find("workflows-page")).not.toBeNull();
  expect(app.byText(app.t("runs.all"))).toBeNull();
});

isolated("Workflow detail › a reader opens every step and approval read-only", async () => {
  const app = await mount(`/workflows/${WORKFLOW}`, { permissions: ["workflow:read"] });
  expect(app.find("workflow-detail")).not.toBeNull();
  expect(app.byText(ui.runs.showAll)).toBeNull();
  expect(app.byText(app.t("wfc.form"))).toBeNull();
  expect(app.byText(app.t("wfc.change"))).toBeNull();
  await app.clickText(app.t("wfc.allSteps"));
  app.at(`/workflows/${WORKFLOW}`);
  expect(app.dom.window.location.search).toBe("");
  expect(app.dom.window.location.hash).toBe("#workflow-section-build");
  expect(app.find("detail-workflows")).not.toBeNull();
  expect(app.find("workflow-detail")).toBeNull();
  expect(app.find("workflow-section-build")).not.toBeNull();
  expect(app.find("workflow-section-approvals")).not.toBeNull();
  expect(app.find("workflow-steps-edit")).toBeNull();
  expect(app.find("workflow-use")).toBeNull();
  expect(app.byText(app.t("col.new"))).toBeNull();
});

const CARD_CHAT = "99999999-9999-4999-8999-999999999999";

for (const [locale, hash] of [
  ["de", ""],
  ["en", "#workflow-section-build"],
] as const)
  isolated(
    `#1817: the page says that a schedule waits for the first confirmation (${locale})`,
    async () => {
      const app = await mount(`/workflows/${WORKFLOW}${hash}`, {
        locale,
        permissions: ALL_PERMISSIONS,
        routes: {
          [`/v1/workflows/${WORKFLOW}`]: () => ({
            ...workflow,
            current_version_id: null,
            current_version: null,
            lifecycle: "draft",
            pending_schedule: {
              cron: "0 7 * * *",
              timezone: "UTC",
              workflow_version_id: "draft",
              state: "activation_required",
            },
            effective_trigger: {
              kind: "schedule",
              source: "definition",
              state: "activation_required",
            },
          }),
          "/v1/conversations": () => ({
            items: [
              {
                ...conversationRecord("Briefing"),
                id: CARD_CHAT,
                status: "awaiting_input",
                owner_id: USER,
                target_workflow_id: WORKFLOW,
              },
            ],
            next_cursor: null,
          }),
        },
      });
      const notice = app.find("workflow-pending-schedule")?.textContent ?? "";
      expect(notice).toContain(app.t("workflowSchedule.waiting.first").split("{rhythm}")[1] ?? "");
      expect(notice).toContain("7:00");
      expect(app.find("workflow-pending-schedule-open")?.getAttribute("href")).toContain(
        `/chat/${CARD_CHAT}`,
      );
      expect(app.text()).not.toContain(app.t("ops.sched.noneText"));
      expect(app.missingKeys()).toEqual([]);
    },
  );

isolated("#1817: a workflow without a waiting schedule shows no notice", async () => {
  const app = await mount(`/workflows/${WORKFLOW}`, { permissions: BASE_PERMISSIONS });
  expect(app.find("workflow-detail")).not.toBeNull();
  expect(app.find("workflow-pending-schedule")).toBeNull();
});
