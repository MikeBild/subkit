import { describe, expect, test } from "bun:test";
import {
  getTaskRunMarker,
  normalizeTaskRunMarker,
  storedTaskRunMarker,
} from "./task-run-marker.ts";

const TASK_ID = "44444444-5555-4666-8777-888888888888";
const RUN_ID = "55555555-6666-4777-8888-999999999999";
const WORKFLOW_ID = "66666666-7777-4888-8999-aaaaaaaaaaaa";
const NIL = "00000000-0000-0000-0000-000000000000";

const marker = {
  task_id: TASK_ID,
  task_run_id: RUN_ID,
  environment: "dev" as const,
  workflow_ids: [WORKFLOW_ID],
  connector_ids: [],
  web_search: false,
};

const sealed = {
  task_id: NIL,
  task_run_id: NIL,
  environment: "dev" as const,
  workflow_ids: [],
  connector_ids: [],
  web_search: false,
  sealed: true as const,
};

describe("task run marker", () => {
  test("keeps valid ids once and drops anything else", () => {
    expect(
      normalizeTaskRunMarker({
        ...marker,
        workflow_ids: [WORKFLOW_ID, WORKFLOW_ID, "nope", 7],
        connector_ids: "nope",
        web_search: "yes",
      }),
    ).toEqual(marker);
  });

  test("marks a scheduled run unattended only for true", () => {
    expect(normalizeTaskRunMarker({ ...marker, unattended: true })).toEqual({
      ...marker,
      unattended: true,
    });
    expect(normalizeTaskRunMarker({ ...marker, unattended: 1 })).toEqual(marker);
  });

  test("rejects a marker that is not a record or names no run", () => {
    expect(normalizeTaskRunMarker([marker])).toBeNull();
    expect(normalizeTaskRunMarker(null)).toBeNull();
    expect(normalizeTaskRunMarker({ ...marker, sealed: true })).toBeNull();
    expect(normalizeTaskRunMarker({ ...marker, task_run_id: "run" })).toBeNull();
    expect(normalizeTaskRunMarker({ ...marker, environment: "staging" })).toBeNull();
  });

  test("seals a stored marker it cannot read", () => {
    expect(storedTaskRunMarker({})).toBeNull();
    expect(storedTaskRunMarker({ task_run: marker })).toEqual(marker);
    expect(storedTaskRunMarker({ task_run: "broken" })).toEqual(sealed);
  });

  test("reads the marker from a draft session", () => {
    expect(getTaskRunMarker({ session: { task_run: marker } })).toEqual(marker);
    expect(getTaskRunMarker({ session: "none" })).toBeNull();
    expect(getTaskRunMarker(undefined)).toBeNull();
  });
});
