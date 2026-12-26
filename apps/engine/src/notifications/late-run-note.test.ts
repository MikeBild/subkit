import { describe, expect, test } from "bun:test";
import { latenessText } from "@shared/schedule-lateness.ts";
import { SLACK_DECISION_COPY } from "../chat/public/decision-copy.ts";
import { lateRunSentence, lateRunSubject, withLateRunNote } from "./late-run-note.ts";

const EXECUTION = "00000000-0000-4000-8000-0000000000e1";
const TASK_RUN = "00000000-0000-4000-8000-0000000000a1";
const TENANT = "00000000-0000-4000-8000-000000000001";

const late = {
  state: "ran_late" as const,
  reason_code: "merged_missed",
  skipped_count: 2,
  planned_at: "2026-11-21T03:00:00.000Z",
  started_at: "2026-11-21T06:00:00.000Z",
};

describe("which run a notification stands for", () => {
  test("execution.succeeded points at its execution, task_run.result_ready at its task run", () => {
    expect(
      lateRunSubject({
        tenant_id: TENANT,
        type: "execution.succeeded",
        payload: { execution_id: EXECUTION },
      }),
    ).toEqual({ execution_ids: [EXECUTION] });
    expect(
      lateRunSubject({
        tenant_id: TENANT,
        type: "task_run.result_ready",
        payload: { task_run_id: TASK_RUN },
      }),
    ).toEqual({ task_run_ids: [TASK_RUN] });
  });

  test("other events, missing or malformed ids stand for no run", () => {
    expect(
      lateRunSubject({
        tenant_id: TENANT,
        type: "execution.failed",
        payload: { execution_id: EXECUTION },
      }),
    ).toBeNull();
    expect(
      lateRunSubject({ tenant_id: TENANT, type: "execution.succeeded", payload: {} }),
    ).toBeNull();
    expect(
      lateRunSubject({
        tenant_id: TENANT,
        type: "task_run.result_ready",
        payload: { task_run_id: "x' OR 1=1" },
      }),
    ).toBeNull();
    expect(
      lateRunSubject({
        tenant_id: TENANT,
        type: "task_run.waiting",
        payload: { task_run_id: TASK_RUN },
      }),
    ).toBeNull();
  });
});

describe("the late-run sentence", () => {
  test("AC-1: a merged late run says how late and how many runs it stands for", () => {
    expect(lateRunSentence(late, "en")).toBe(
      "Ran 3 hours later than planned. 2 earlier planned runs were merged into this one.",
    );
    expect(lateRunSentence(late, "de")).toBe(
      SLACK_DECISION_COPY.de.ranLate(
        latenessText(late.planned_at, late.started_at, "de"),
        false,
        2,
      ),
    );
    expect(lateRunSentence(late, "de")).not.toBe(lateRunSentence(late, "en"));
  });

  test("the sleeping computer is named as the reason", () => {
    expect(
      lateRunSentence({ ...late, reason_code: "computer_asleep", skipped_count: 0 }, "en"),
    ).toBe("Ran 3 hours later than planned because the computer was asleep.");
  });

  test("AC-1: an on-time run, a missing occurrence or a missing start carry no sentence", () => {
    expect(lateRunSentence({ ...late, state: "ran", reason_code: null }, "en")).toBeNull();
    expect(lateRunSentence(undefined, "en")).toBeNull();
    expect(lateRunSentence({ ...late, started_at: null }, "en")).toBeNull();
  });
});

describe("a delivery with the note", () => {
  const delivery = {
    tenant_id: TENANT,
    workspace_id: "W",
    channel_id: "C",
    kind: "message" as const,
    text: "[INFO] execution.succeeded",
    notification: {
      severity: "info",
      event_type: "execution.succeeded",
      event_payload: { execution_id: EXECUTION } as Record<string, unknown>,
    },
  };

  test("the note goes on its own line and into the payload the inbox keeps", () => {
    expect(withLateRunNote(delivery, "Ran 3 hours later than planned.", false)).toEqual({
      ...delivery,
      text: "[INFO] execution.succeeded\nRan 3 hours later than planned.",
      notification: {
        ...delivery.notification,
        event_payload: { execution_id: EXECUTION, late_run: "Ran 3 hours later than planned." },
      },
    });
  });

  test("a card that already carries the note keeps the text as it is", () => {
    const next = withLateRunNote(delivery, "Ran 3 hours later than planned.", true);
    expect(next.text).toBe(delivery.text);
    expect(next.notification?.event_payload).toMatchObject({
      late_run: "Ran 3 hours later than planned.",
    });
  });

  test("no note leaves the delivery unchanged", () => {
    expect(withLateRunNote(delivery, null, false)).toBe(delivery);
  });
});
