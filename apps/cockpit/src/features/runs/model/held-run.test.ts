import { expect, test } from "bun:test";
import { heldRunRelease, heldRunResolution } from "./held-run";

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

test("a held run whose writes were sent points at the run that sent them", () => {
  const held = "c1f3a0d2-6b7e-4f19-9a52-3e8d7c6b5a41";
  const children = [
    {
      id: "9d2e7f60-1b3c-4a5d-8e9f-0a1b2c3d4e5f",
      parent_execution_id: held,
      hold_writes: true,
      created_at: "2026-12-08T09:00:00.000Z",
    },
    {
      id: "5a6b7c8d-9e0f-4a1b-8c2d-3e4f5a6b7c8d",
      parent_execution_id: held,
      hold_writes: false,
      created_at: "2026-12-08T09:05:00.000Z",
    },
  ];
  expect(heldRunRelease(children)).toBe("5a6b7c8d-9e0f-4a1b-8c2d-3e4f5a6b7c8d");
});

test("a held run without a sending child still offers to send", () => {
  expect(heldRunRelease([])).toBeNull();
  expect(heldRunRelease(undefined)).toBeNull();
  expect(
    heldRunRelease([{ id: "r", hold_writes: true, created_at: "2026-12-08T09:00:00.000Z" }]),
  ).toBeNull();
});
