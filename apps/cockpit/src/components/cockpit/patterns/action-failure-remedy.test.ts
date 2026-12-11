import { describe, expect, test } from "bun:test";
import { translate } from "@/lib/i18n";
import { failureRemedyAction } from "./action-failure";

const t = ((key: Parameters<typeof translate>[1], values?: Record<string, string>) =>
  translate("de", key, values)) as Parameters<typeof failureRemedyAction>[1];
const href = () => "/cockpit/settings?area=ai";

describe("failure remedy action", () => {
  test("missing AI access offers to set it up instead of asking an administrator", () => {
    const action = failureRemedyAction(
      { title: "Start failed", error: { status: 403, code: "ai_access_missing" } },
      t,
      href,
    );
    expect(action?.label).toBe(translate("de", "remedy.aiSettings"));
  });

  test("other forbidden errors still ask an administrator", () => {
    const action = failureRemedyAction(
      { title: "Not allowed", error: { status: 403, code: "forbidden" } },
      t,
      href,
    );
    expect(action?.label).toBe(translate("de", "remedy.admin"));
  });
});
