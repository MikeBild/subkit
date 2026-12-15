import { describe, expect, test } from "bun:test";
import { translate } from "@/lib/i18n";
import { savedWorkflowBadgeKey } from "./saved-badge";

const VERSION = "8b9807dd-d352-4583-8293-55f7fae9dc89";

describe("the chat header names the real state of the saved workflow", () => {
  test("a workflow the final card turned on reads as on, not only saved", () => {
    const key = savedWorkflowBadgeKey({
      lifecycle: "active",
      current_version_id: VERSION,
      operating_status: "active",
    });
    expect(translate("de", key)).toBe("Eingeschaltet");
    expect(translate("en", key)).toBe("Switched on");
  });

  test("a switched-off workflow reads as off", () => {
    const key = savedWorkflowBadgeKey({
      lifecycle: "active",
      current_version_id: VERSION,
      operating_status: "disabled",
    });
    expect(translate("de", key)).toBe("Ausgeschaltet");
  });

  test("a saved draft without a confirmed version stays saved", () => {
    const key = savedWorkflowBadgeKey({
      lifecycle: "draft",
      current_version_id: null,
      operating_status: "unapproved",
    });
    expect(translate("de", key)).toBe("Workflow gespeichert");
    expect(translate("de", savedWorkflowBadgeKey(undefined))).toBe("Workflow gespeichert");
  });

  test("switched on without a valid approval does not read as on", () => {
    const repair = savedWorkflowBadgeKey({
      lifecycle: "active",
      current_version_id: VERSION,
      operating_status: "repair_required",
    });
    expect(repair).toBe("automation.state.repair");
    for (const operating_status of ["waiting_approval", "unapproved"] as const) {
      const key = savedWorkflowBadgeKey({
        lifecycle: "active",
        current_version_id: VERSION,
        operating_status,
      });
      expect(translate("de", key)).toBe("Wartet auf Freigabe");
    }
  });
});
