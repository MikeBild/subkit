import { describe, expect, test } from "bun:test";
import { translate } from "@/lib/i18n";
import { engineAuditActions } from "./audit-engine-actions";
import { ENTRY } from "./audit-entries-fixtures";
import {
  AUDIT_KINDS,
  auditChipCounts,
  auditEffects,
  auditJumps,
  auditKindCounts,
  auditSentence,
  entryKind,
} from "./audit-kinds";

const ACTIONS = engineAuditActions();

describe("every audit action has a kind and a sentence (F044)", () => {
  test("in German and English, with and without a recorded name", () => {
    expect(ACTIONS.length).toBeGreaterThan(300);
    for (const locale of ["de", "en"] as const) {
      const t = (key: Parameters<typeof translate>[1], values?: Record<string, string | number>) =>
        translate(locale, key, values);
      for (const action of ACTIONS) {
        const resource_type = action.slice(0, action.indexOf("."));
        for (const resource_name of ["Open issues", null]) {
          const entry = { ...ENTRY, action, resource_type, resource_name, kind: undefined };
          expect(AUDIT_KINDS, action).toContain(entryKind(entry));
          const sentence = auditSentence(entry, t);
          expect(sentence, action).not.toContain(action);
          expect(sentence, action).not.toMatch(/Sonstiger Eintrag|Other entry|\{|\}/);
          expect(sentence.length, action).toBeGreaterThan(4);
        }
      }
    }
  });

  test("the sentence names the object and the verb", () => {
    const en = (key: Parameters<typeof translate>[1], values?: Record<string, string | number>) =>
      translate("en", key, values);
    const sentence = (action: string, resource_name: string | null) =>
      auditSentence({ action, result: "success", resource_type: "workflow", resource_name }, en);
    expect(sentence("connector.docs_ingested", "GitHub")).toBe("“GitHub” read in");
    expect(sentence("workflow.version_restored", "Open issues")).toBe(
      `${translate("en", "audit.action.workflowRestored")}: “Open issues”`,
    );
    expect(sentence("workflow.committed_override", null)).toBe("Workflow: changed");
  });

  test("the engine's kind wins over the local rule", () => {
    expect(entryKind({ action: "workflow.updated", result: "success", kind: "approval" })).toBe(
      "approval",
    );
    expect(entryKind({ action: "workflow.updated", result: "denied" })).toBe("error");
  });

  test("counts every kind and jumps to each recorded object", () => {
    const counts = auditKindCounts([
      { action: "execution.completed", result: "success" },
      { action: "execution.failed", result: "success" },
      { action: "approval.approved", result: "success" },
    ]);
    expect(counts).toEqual({ approval: 1, run: 1, change: 0, created: 0, error: 1, access: 0 });
    const jumps = auditJumps({ ...ENTRY, conversation_id: "c1", workflow_id: "w1", task_id: null });
    expect(jumps.map((jump) => jump.kind)).toEqual(["conversation", "workflow"]);
  });

  test("chip counts come from the server facet, else from the loaded entries", () => {
    const loaded = [
      { action: "execution.completed", result: "success" },
      { action: "approval.approved", result: "success" },
    ];
    const facet = { all: 40, approval: 3, run: 30, change: 2, created: 1, error: 4, access: 0 };
    expect(auditChipCounts(loaded, facet)).toEqual(facet);
    expect(auditChipCounts(loaded)).toEqual({
      all: 2,
      approval: 1,
      run: 1,
      change: 0,
      created: 0,
      error: 0,
      access: 0,
    });
  });

  test("effects follow the recorded effect class", () => {
    expect(auditEffects({ effect_class: "read" })).toEqual(["read", "none"]);
    expect(auditEffects({ effect_class: "write" })).toEqual(["write"]);
    expect(auditEffects({})).toEqual([]);
  });
});
