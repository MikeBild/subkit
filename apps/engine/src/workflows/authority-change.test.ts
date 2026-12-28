import { describe, expect, test } from "bun:test";
import { pendingAuthorityChange } from "./authority-change.ts";
import type { BoundaryGrowth } from "./authority-growth.ts";

const wider: BoundaryGrowth = {
  kind: "new_target",
  connector_id: null,
  target: "https://wider.example.invalid/submit",
  effect: "write",
};

const facts = {
  workflow_version_id: "00000000-0000-4000-8000-000000001739",
  version: 2,
  environment: "dev" as const,
  recorded_growth: { dev: [wider] },
  approved: false,
};

describe("pendingAuthorityChange", () => {
  test("names the growth recorded for the requested environment", () => {
    expect(pendingAuthorityChange(facts)).toEqual({
      workflow_version_id: facts.workflow_version_id,
      version: 2,
      environment: "dev",
      growth: [wider],
    });
  });

  test("a live approval of this version leaves no pending difference", () => {
    expect(pendingAuthorityChange({ ...facts, approved: true })).toBeNull();
  });

  test("growth recorded for another environment is not this run's difference", () => {
    expect(pendingAuthorityChange({ ...facts, environment: "prod" })).toBeNull();
  });

  test("missing, empty or malformed records invent no difference", () => {
    expect(pendingAuthorityChange({ ...facts, recorded_growth: null })).toBeNull();
    expect(pendingAuthorityChange({ ...facts, recorded_growth: { dev: [] } })).toBeNull();
    expect(
      pendingAuthorityChange({ ...facts, recorded_growth: { dev: [{ kind: "x" }] } }),
    ).toBeNull();
  });
});
