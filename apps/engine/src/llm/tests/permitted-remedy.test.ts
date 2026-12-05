import { describe, expect, it } from "bun:test";
import { declaredContinuation } from "../runtime/permitted-remedy.ts";

const continuationIn = declaredContinuation as (
  output: unknown,
  stepTools?: ReadonlySet<string>,
) => string | null;

describe("declaredContinuation names only tools of this step (#1059)", () => {
  const output = { ok: true, data: { next_required_tool: "save_connector_draft" } };

  it("returns the declared tool when no step tool set is given", () => {
    expect(declaredContinuation(output)).toBe("save_connector_draft");
  });

  it("never returns a next_required_tool outside the step's tools", () => {
    expect(continuationIn(output, new Set())).toBeNull();
    expect(continuationIn(output, new Set(["probe_connector_draft"]))).toBeNull();
    expect(
      continuationIn({ ok: true, next_required_tool: "save_connector_draft" }, new Set()),
    ).toBeNull();
  });

  it("returns the declared tool when the step exposes it", () => {
    expect(continuationIn(output, new Set(["save_connector_draft"]))).toBe("save_connector_draft");
  });
});
