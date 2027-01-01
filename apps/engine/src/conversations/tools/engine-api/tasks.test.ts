import { describe, expect, test } from "bun:test";
import { APPROVAL_CLASS_OF_TOOL } from "@shared/approval-classes.ts";
import {
  abortTaskRunOperation,
  getTaskRunOperation,
  startTaskRunOperation,
} from "../../../api/operations/task-runs.ts";
import {
  findTaskOperation,
  getTaskOperation,
  listTasksOperation,
  pauseTaskOperation,
  resumeTaskOperation,
} from "../../../api/operations/tasks.ts";
import { toConversationTool } from "../../../api/operations/tool.ts";
import { TASK_RESULT_STEP_ID } from "../../../tasks/index.ts";
import { policyDecide } from "../../../tools/policy.ts";
import { conversationToolProvider } from "../../../tools/providers/conversation.ts";
import { createEmptyDraftDocument } from "../../authoring-state/index.ts";
import {
  buildPendingOutputForTool,
  canSetConversationToolPolicy,
  decideToolMode,
} from "../../tool-policies.ts";
import {
  filterByAuthoringPalette,
  filterByTaskRunPalette,
  TASK_RUN_TOOLS,
} from "../authoring-palette.ts";
import { type ConversationTool, getTool } from "../index.ts";
import { normalizeToolResultPayload, toolCallOutcome } from "../result-payload.ts";
import {
  findTaskTool,
  getTaskRunTool,
  getTaskTool,
  listTasksTool,
  TASK_TOOLS_OUTSIDE_RUN,
} from "./tasks.ts";
import { SAVE_TASK_RESULT_STEP_ID, taskPlanTemplate } from "./writes/save-task.ts";
import {
  abortTaskRunTool,
  pauseTaskTool,
  resumeTaskTool,
  runTaskTool,
  taskWriteTools,
} from "./writes/tasks.ts";

const READ_TOOLS = ["find_task", "get_task", "get_task_run", "list_tasks"];
const RUN_TOOLS = ["abort_task_run", "pause_task", "resume_task", "run_task"];

const BOUND: Array<[ConversationTool, ConversationTool]> = [
  [listTasksTool, toConversationTool(listTasksOperation)],
  [findTaskTool, toConversationTool(findTaskOperation)],
  [getTaskTool, toConversationTool(getTaskOperation)],
  [getTaskRunTool, toConversationTool(getTaskRunOperation)],
  [runTaskTool, toConversationTool(startTaskRunOperation)],
  [abortTaskRunTool, toConversationTool(abortTaskRunOperation)],
  [pauseTaskTool, toConversationTool(pauseTaskOperation)],
  [resumeTaskTool, toConversationTool(resumeTaskOperation)],
];

const ASKS = [true, false] as const;
const ID = "0f0f0f0f-0f0f-4f0f-8f0f-0f0f0f0f0f0f";

function modeOf(
  tool: string,
  category: "tenant_read" | "tenant_write",
  ask_before_writing: boolean,
) {
  return decideToolMode({ tool, category, input: {}, overrides: {}, ask_before_writing }).mode;
}

function mcpNames(mcpMode: "product" | "authoring" | "admin"): string[] {
  return conversationToolProvider
    .list({ surface: "mcp", mcpMode, readOnly: mcpMode !== "admin" })
    .map((tool) => tool.name)
    .filter((name) => name.includes("task"))
    .sort();
}

describe("task tools", () => {
  test("the lazily loaded tools describe exactly what their operations bind", () => {
    for (const [lazy, bound] of BOUND) {
      expect({
        name: lazy.name,
        description: lazy.description,
        category: lazy.category,
        permission: lazy.permission,
      }).toEqual({
        name: bound.name,
        description: bound.description,
        category: bound.category,
        permission: bound.permission,
      });
      expect(lazy.inputSchema).toBe(bound.inputSchema);
    }
  });

  test("every task tool is registered under a plain name", () => {
    for (const name of [...READ_TOOLS, ...RUN_TOOLS, "save_task"]) {
      expect(name).toMatch(/^[A-Za-z0-9_-]+$/);
      expect(getTool(name)?.name).toBe(name);
    }
  });

  test("reads never ask", () => {
    for (const ask of ASKS)
      for (const tool of [listTasksTool, findTaskTool, getTaskTool, getTaskRunTool])
        expect(modeOf(tool.name, "tenant_read", ask)).toBe("no_confirm");
  });

  test("run_task asks exactly when run_workflow asks", () => {
    for (const ask of ASKS)
      expect(modeOf("run_task", "tenant_write", ask)).toBe(
        modeOf("run_workflow", "tenant_write", ask),
      );
    expect(modeOf("run_task", "tenant_write", true)).toBe("confirm_before_execution");
    expect(modeOf("run_task", "tenant_write", false)).toBe("no_confirm");
  });

  test("abort_task_run and save_task always ask", () => {
    for (const tool of ["abort_task_run", "save_task"])
      for (const ask of ASKS) expect(modeOf(tool, "tenant_write", ask)).not.toBe("no_confirm");
  });

  test("a direct MCP call of abort_task_run or save_task needs a confirmation", () => {
    for (const tool of ["abort_task_run", "save_task"]) {
      const call = { tool, category: "tenant_write", surface: "mcp" } as const;
      expect(policyDecide({ ...call, args: {} }).kind).toBe("needs_confirm");
      expect(policyDecide({ ...call, args: { __policy_confirmed: true } }).kind).toBe("proceed");
    }
    expect(
      policyDecide({ tool: "run_task", category: "tenant_write", surface: "mcp", args: {} }).kind,
    ).toBe(
      policyDecide({ tool: "run_workflow", category: "tenant_write", surface: "mcp", args: {} })
        .kind,
    );
  });

  test("a no-confirm override cannot be stored for a task write", () => {
    for (const tool of ["run_task", "abort_task_run", "pause_task", "resume_task", "save_task"]) {
      expect(canSetConversationToolPolicy(tool, "no_confirm")).toBe(false);
      expect(
        decideToolMode({
          tool,
          category: "tenant_write",
          input: {},
          overrides: { [tool]: "no_confirm" },
          ask_before_writing: true,
        }).mode,
      ).toBe("confirm_before_execution");
    }
  });

  test("a normal chat offers the write tools, a task run offers no task tool", () => {
    const tools = [...READ_TOOLS, ...RUN_TOOLS, "save_task"].map((name) => getTool(name));
    const present = tools.filter((tool): tool is ConversationTool => tool !== undefined);
    expect(present).toHaveLength(9);
    const chat = filterByAuthoringPalette(present, createEmptyDraftDocument(), new Set());
    expect(chat.map((tool) => tool.name).sort()).toEqual(
      [...READ_TOOLS, ...RUN_TOOLS, "save_task"].sort(),
    );
    expect(filterByTaskRunPalette(present)).toEqual([]);
    for (const name of [...READ_TOOLS, ...RUN_TOOLS, "save_task"])
      expect(TASK_RUN_TOOLS.has(name)).toBe(false);
  });

  test("the confirmation cards say in one sentence what will happen", () => {
    expect(buildPendingOutputForTool("run_task", { task_id: ID })).toEqual({
      summary: `Start a run of the task ${ID} now, in its own conversation.`,
      task_id: ID,
    });
    expect(buildPendingOutputForTool("abort_task_run", { task_run_id: ID })).toEqual({
      summary: `Stop the task run ${ID}; it cannot be continued afterwards.`,
      task_run_id: ID,
    });
    expect(buildPendingOutputForTool("pause_task", { task_id: ID })).toEqual({
      summary: `Pause the task ${ID}: no run starts, and a running run sleeps until the task is resumed.`,
      task_id: ID,
    });
    expect(buildPendingOutputForTool("resume_task", { task_id: ID })).toEqual({
      summary: `Resume the task ${ID}: runs may start again, and a run that slept through the pause continues.`,
      task_id: ID,
    });
    expect(buildPendingOutputForTool("abort_execution", { execution_id: ID })).toEqual({
      summary: `Stop the workflow run ${ID}; steps that already ran are not undone.`,
      execution_id: ID,
    });
    expect(
      buildPendingOutputForTool("save_task", {
        name: "Weekly report",
        environment: "prod",
        schedule_cron: "0 8 * * 1",
        schedule_timezone: "Europe/Berlin",
        workflow_ids: [ID, ID],
        connector_ids: [ID],
        skill_slugs: [],
        web_search: true,
      }),
    ).toEqual({
      summary:
        "Save the task “Weekly report”: it runs on the schedule 0 8 * * 1 (Europe/Berlin) once it has its standing permission, and it may use 2 workflows, 1 connector and web search.",
      name: "Weekly report",
      environment: "prod",
    });
    expect(buildPendingOutputForTool("save_task", { name: "By hand" })?.summary).toBe(
      "Save the task “By hand”: it runs only when someone starts it, and it may use no workflow, connector, skill or web search.",
    );
    expect(
      buildPendingOutputForTool("save_task", {
        name: "Once",
        schedule_run_at: "2031-01-01T08:00:00.000Z",
        skill_slugs: ["report"],
      })?.summary,
    ).toBe(
      "Save the task “Once”: it runs once at 2031-01-01T08:00:00.000Z once it has its standing permission, and it may use 1 skill.",
    );
    expect(buildPendingOutputForTool("save_task", { task_id: ID, expected_revision: 2 })).toEqual({
      summary: `Update the task ${ID}: its schedule stays as it is, and what it may use stays as it is.`,
      task_id: ID,
    });
    expect(
      buildPendingOutputForTool("save_task", {
        task_id: ID,
        name: "Renamed",
        schedule_cron: null,
        schedule_run_at: null,
        web_search: false,
      })?.summary,
    ).toBe(
      "Update the task “Renamed”: it runs only when someone starts it, and it may use no workflow, connector, skill or web search.",
    );
    expect(buildPendingOutputForTool("run_task", null)?.summary).toContain("(unknown)");
    expect(buildPendingOutputForTool("abort_task_run", [])?.summary).toContain("(unknown)");
  });

  test("product mode lists reads and run control, save_task needs authoring", () => {
    expect(mcpNames("product")).toEqual([...RUN_TOOLS, ...READ_TOOLS].sort());
    expect(mcpNames("authoring")).toEqual([...RUN_TOOLS, ...READ_TOOLS, "save_task"].sort());
    expect(mcpNames("admin")).toEqual([...RUN_TOOLS, ...READ_TOOLS, "save_task"].sort());
    const product = { surface: "mcp", mcpMode: "product", readOnly: true } as const;
    expect(conversationToolProvider.resolve("save_task", product)).toBeUndefined();
    expect(conversationToolProvider.resolve("run_task", product)?.descriptor.rbac?.permission).toBe(
      "task:run",
    );
  });

  test("the MCP permission check names the task or the run", () => {
    const admin = { surface: "mcp", mcpMode: "admin" } as const;
    const id = "0f0f0f0f-0f0f-4f0f-8f0f-0f0f0f0f0f0f";
    const rbac = (name: string) => conversationToolProvider.resolve(name, admin)?.descriptor.rbac;
    expect(rbac("run_task")?.resource?.({ task_id: id })).toEqual({ type: "task", id });
    expect(rbac("abort_task_run")?.resource?.({ task_run_id: id })).toEqual({
      type: "task_run",
      id,
    });
    expect(rbac("pause_task")).toMatchObject({ permission: "task:pause" });
    expect(rbac("pause_task")?.resource?.({ task_id: id })).toEqual({ type: "task", id });
    expect(rbac("resume_task")).toMatchObject({ permission: "task:resume" });
    expect(rbac("resume_task")?.resource?.({ task_id: id })).toEqual({ type: "task", id });
    expect(rbac("abort_execution")).toMatchObject({ permission: "execution:abort" });
    expect(rbac("abort_execution")?.resource?.({ execution_id: id })).toEqual({
      type: "execution",
      id,
    });
    expect(rbac("get_task")?.resource?.({ id })).toEqual({ type: "task", id });
    expect(rbac("save_task")?.permission).toBe("task:write");
    expect(rbac("save_task")?.resource?.({})).toBeNull();
  });
});

describe("stopping and pausing from the chat and over MCP", () => {
  test("AC-9: abort_task_run points to pause_task, not to the Cockpit", () => {
    expect(abortTaskRunTool.description).toContain("`pause_task`");
    expect(abortTaskRunTool.description).not.toContain("Cockpit");
  });

  test("abort_execution is offered in a normal chat and in every MCP mode, not in a task run", () => {
    const tool = getTool("abort_execution");
    if (!tool) throw new Error("abort_execution is not registered");
    const chat = filterByAuthoringPalette([tool], createEmptyDraftDocument(), new Set());
    expect(chat).toHaveLength(1);
    expect(filterByTaskRunPalette([tool])).toEqual([]);
    for (const mcpMode of ["product", "authoring", "admin"] as const)
      for (const readOnly of [true, false])
        expect(
          conversationToolProvider.resolve("abort_execution", {
            surface: "mcp",
            mcpMode,
            readOnly,
          }),
        ).toBeDefined();
  });

  test("AC-8: every tool that changes a task is refused in a run with the task code", () => {
    expect([...TASK_TOOLS_OUTSIDE_RUN].sort()).toEqual(
      taskWriteTools.map((tool) => tool.name).sort(),
    );
  });

  test("the descriptions stay short, so the catalog keeps its size", () => {
    for (const name of ["abort_execution", "pause_task", "resume_task"]) {
      const description = getTool(name)?.description ?? "";
      expect(description.length).toBeGreaterThan(0);
      expect(description.length).toBeLessThanOrEqual(320);
    }
  });

  test("AC-6: the tools belong to the agreed approval classes", () => {
    expect(APPROVAL_CLASS_OF_TOOL.abort_execution).toBe("runs");
    expect(APPROVAL_CLASS_OF_TOOL.pause_task).toBe("subkit_changes");
    expect(APPROVAL_CLASS_OF_TOOL.resume_task).toBe("subkit_changes");
  });

  test("AC-7: a missing permission in the chat reads forbidden and still counts as denied", () => {
    for (const name of ["abort_execution", "pause_task", "resume_task"]) {
      const refused = getTool(name)?.permission?.denyResult?.("task:pause", "no role");
      if (!refused) throw new Error(`${name} has no refusal`);
      expect(normalizeToolResultPayload(refused)).toMatchObject({ error_code: "forbidden" });
      expect(toolCallOutcome(refused)).toBe("denied");
    }
  });
});

describe("save_task plan template", () => {
  test("uses the step id the task service reserves for the result confirmation", () => {
    expect(SAVE_TASK_RESULT_STEP_ID).toBe(TASK_RESULT_STEP_ID);
  });

  test("drops the result step and everything a conversation recorded", () => {
    const template = taskPlanTemplate(
      {
        title: "Plan",
        goal: "Old goal",
        steps: [
          {
            id: "collect",
            label: "Collect",
            criterion: {
              kind: "assessment",
              description: "Complete",
              result: "A result long enough to pass the schema.",
            },
            depends_on: [],
            evidence_ids: ["5eed0000-0000-4000-8000-000000000001"],
            note: "seen",
            progress: "blocked",
            next_action: {
              label: "Ask",
              owner: null,
              elicitation_id: "5eed0000-0000-4000-8000-000000000002",
            },
          },
          {
            id: "run",
            label: "Run",
            criterion: {
              kind: "execution_succeeded",
              workflow_id: "5eed0000-0000-4000-8000-000000000003",
              environment: "dev",
              after: "2026-01-01T00:00:00.000Z",
            },
            depends_on: ["collect", SAVE_TASK_RESULT_STEP_ID],
            evidence_ids: [],
            note: null,
            progress: "open",
            next_action: null,
          },
          {
            id: SAVE_TASK_RESULT_STEP_ID,
            label: "Old goal",
            criterion: { kind: "human_confirmation", question: "Old goal" },
            depends_on: ["collect", "run"],
            evidence_ids: [],
            note: null,
            progress: "open",
            next_action: null,
          },
        ],
        cancelled: false,
        completion_step_id: SAVE_TASK_RESULT_STEP_ID,
      },
      "New goal",
    );
    expect(template).toEqual({
      title: "Plan",
      goal: "New goal",
      steps: [
        {
          id: "collect",
          label: "Collect",
          criterion: { kind: "assessment", description: "Complete", result: null },
          depends_on: [],
          evidence_ids: [],
          note: null,
          progress: "open",
          next_action: { label: "Ask", owner: null, elicitation_id: null },
        },
        {
          id: "run",
          label: "Run",
          criterion: {
            kind: "execution_succeeded",
            workflow_id: "5eed0000-0000-4000-8000-000000000003",
            environment: "dev",
            after: "2026-01-01T00:00:00.000Z",
          },
          depends_on: ["collect"],
          evidence_ids: [],
          note: null,
          progress: "open",
          next_action: null,
        },
      ],
      cancelled: false,
      completion_step_id: null,
    });
  });
});
