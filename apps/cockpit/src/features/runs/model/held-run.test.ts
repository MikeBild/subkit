import { expect, test } from "bun:test";
import { heldRunResolution } from "./held-run";

const approved = (workflow_version_id: string) => ({
  state: "approved" as const,
  ready_for_new_run: true,
  authority_id: null,
  valid_from: null,
  workflow_version_id,
  version: 1,
  valid_until: null,
  max_runs: null,
  remaining_runs: null,
});

const heldProd = { execution_environment: "prod" as const, workflow_version_id: "v1" };

test("a held run of the confirmed version is sent under its approval", () => {
  expect(
    heldRunResolution(heldProd, {
      current_version_id: "v1",
      authority_environments: { dev: null, prod: approved("v1") },
    }),
  ).toBe("send");
});

test("a held run of an older version runs the confirmed current version instead", () => {
  expect(
    heldRunResolution(heldProd, {
      current_version_id: "v2",
      authority_environments: { dev: null, prod: approved("v2") },
    }),
  ).toBe("run");
});

test("without a ready approval the held run leads to the confirmation", () => {
  expect(
    heldRunResolution(heldProd, {
      current_version_id: "v1",
      authority_environments: {
        dev: null,
        prod: { ...approved("v1"), state: "revoked", ready_for_new_run: false },
      },
    }),
  ).toBe("confirm");
  expect(
    heldRunResolution(heldProd, {
      current_version_id: "v1",
      authority_environments: { dev: null, prod: null },
    }),
  ).toBe("confirm");
});
