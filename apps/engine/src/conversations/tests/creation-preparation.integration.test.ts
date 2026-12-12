import { describe, expect, test } from "bun:test";
import { eq } from "drizzle-orm";
import { workflowsSchedules } from "../../db/schema/index.ts";
import { decideToolMode } from "../tool-policies.ts";
import { dryRunWorkflowTool } from "../tools/dry-run-workflow.ts";
import { createScheduleTool } from "../tools/engine-api/writes/schedules.ts";
import { preparesOpenCreation } from "../tools/sdk-wrap/invoke/creation-preparation.ts";
import type { DraftDocument } from "../types.ts";
import { makeCtx, usePreviewJudgeSetup } from "./preview-judge-fixtures.ts";

usePreviewJudgeSetup();

const CRON = "0 7 * * *";

function draftFor(slug: string): DraftDocument {
  return {
    workflow: {
      name: slug,
      slug,
      steps: [
        {
          id: "shape",
          kind: "transform",
          language: "javascript",
          expression: `return { text: "Tomorrow in Berlin: 5 °C" };`,
        },
      ],
    },
  } as unknown as DraftDocument;
}

async function savedCreation(slug: string) {
  const creation = makeCtx(draftFor(slug));
  const preview = await dryRunWorkflowTool.execute(creation, { input: null });
  expect(preview.ok).toBe(true);
  const workflow = (creation.current().state?.persisted_resources ?? []).find(
    (resource) => resource.kind === "workflow",
  );
  if (!workflow) throw new Error("the green preview did not save the workflow");
  return { creation, workflow_id: workflow.id };
}

describe("a schedule inside the open creation", () => {
  test("is a preparation write, written paused and held for the final card", async () => {
    const { creation, workflow_id } = await savedCreation("creation-held-schedule");
    const args = { workflow_id, cron: CRON, timezone: "Europe/Berlin" };
    const prepared = await preparesOpenCreation(creation, "create_schedule", args);
    expect(prepared).toBe(true);
    expect(
      decideToolMode({
        tool: "create_schedule",
        category: "tenant_write",
        input: args,
        overrides: {},
        creation_preparation: prepared,
      }).mode,
    ).toBe("no_confirm");

    const result = await createScheduleTool.execute(creation, args);
    expect(result.ok).toBe(true);
    expect(result.data).toMatchObject({ paused: true, held_until_final_card: true });
    const [row] = await creation.db
      .select()
      .from(workflowsSchedules)
      .where(eq(workflowsSchedules.workflow_id, workflow_id));
    expect(row?.paused).toBe(true);
  });

  test("from a conversation that did not build the workflow, it still asks and is not held", async () => {
    const { workflow_id } = await savedCreation("creation-foreign-schedule");
    const elsewhere = makeCtx(draftFor("creation-foreign-schedule-other"));
    const args = { workflow_id, cron: CRON };
    const prepared = await preparesOpenCreation(elsewhere, "create_schedule", args);
    expect(prepared).toBe(false);
    expect(
      decideToolMode({
        tool: "create_schedule",
        category: "tenant_write",
        input: args,
        overrides: {},
        creation_preparation: prepared,
      }).mode,
    ).toBe("confirm_before_execution");
  });

  test("with ask before writing on, the same schedule still asks", async () => {
    const { creation, workflow_id } = await savedCreation("creation-ask-before-writing");
    const args = { workflow_id, cron: CRON };
    expect(
      decideToolMode({
        tool: "create_schedule",
        category: "tenant_write",
        input: args,
        overrides: {},
        ask_before_writing: true,
        creation_preparation: await preparesOpenCreation(creation, "create_schedule", args),
      }).mode,
    ).toBe("confirm_before_execution");
    expect(
      decideToolMode({
        tool: "save_connector_draft",
        category: "tenant_write",
        input: {},
        overrides: {},
        ask_before_writing: true,
        creation_preparation: true,
      }).mode,
    ).toBe("confirm_before_execution");
  });

  test("a delete inside the creation keeps asking", async () => {
    const { creation, workflow_id } = await savedCreation("creation-delete-asks");
    expect(
      decideToolMode({
        tool: "delete_workflow",
        category: "tenant_write",
        input: { workflow_id },
        overrides: {},
        creation_preparation: await preparesOpenCreation(creation, "delete_workflow", {
          workflow_id,
        }),
      }).mode,
    ).toBe("confirm_before_execution");
  });
});
