import { expect, test } from "bun:test";
import { runConfirmationReason } from "./policy.ts";

test("PROJ-10 AC-4: a workflow run's reason names its Run row", () => {
  expect(runConfirmationReason("00000000-0000-4000-8000-0000000000a1")).toEqual({
    class: "run",
    rule_id: "00000000-0000-4000-8000-0000000000a1",
    scope: "workflow",
    change_url: "/cockpit/settings?area=rules&rule_id=00000000-0000-4000-8000-0000000000a1",
  });
});
