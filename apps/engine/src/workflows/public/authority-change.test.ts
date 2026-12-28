import { describe, expect, test } from "bun:test";
import { type BoundaryGrowth, pendingAuthorityChange } from "./authority-change.ts";

const wider: BoundaryGrowth = {
  kind: "new_target",
  connector_id: null,
  target: "https://wider.example.invalid/submit",
  effect: "write",
};

const facts = {
  workflow_version_id: "00000000-0000-4000-8000-000000001739",
  version: 2,
  recorded_growth: { dev: [wider] } as Record<string, unknown>,
  approved_environments: [] as ("dev" | "prod")[],
};

describe("pendingAuthorityChange", () => {
  test("names the growth recorded for the requested environment", () => {
    expect(pendingAuthorityChange(facts, "dev")).toEqual({
      workflow_version_id: facts.workflow_version_id,
      version: 2,
      environment: "dev",
      growth: [wider],
    });
  });

  test("without a requested environment, the only environment with growth is named", () => {
    expect(pendingAuthorityChange(facts, null)?.environment).toBe("dev");
  });

  test("without a requested environment, growth in both environments stays unnamed", () => {
    const both = { ...facts, recorded_growth: { dev: [wider], prod: [wider] } };
    expect(pendingAuthorityChange(both, null)).toBeNull();
    expect(pendingAuthorityChange(both, "prod")?.environment).toBe("prod");
  });

  test("a live approval of this version leaves no pending difference", () => {
    expect(pendingAuthorityChange({ ...facts, approved_environments: ["dev"] }, "dev")).toBeNull();
  });

  test("growth recorded for another environment is not this run's difference", () => {
    expect(pendingAuthorityChange(facts, "prod")).toBeNull();
  });

  test("missing, empty or malformed records invent no difference", () => {
    expect(pendingAuthorityChange({ ...facts, recorded_growth: null }, "dev")).toBeNull();
    expect(pendingAuthorityChange({ ...facts, recorded_growth: { dev: [] } }, "dev")).toBeNull();
    expect(
      pendingAuthorityChange({ ...facts, recorded_growth: { dev: [{ kind: "x" }] } }, "dev"),
    ).toBeNull();
  });
});
