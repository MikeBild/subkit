import { describe, expect, test } from "bun:test";
import { type Translate, translate } from "@/lib/i18n";
import { auditActorLine, auditRunFacts } from "./audit-run-actor";
import type { TimelineEntry } from "./audit-timeline-model";

const de: Translate = (key, params) => translate("de", key, params);
const en: Translate = (key, params) => translate("en", key, params);
const PERSON = "00000000-0000-4000-8000-00000000a11d";
const identities = [{ kind: "user" as const, id: PERSON, label: "Mike" }];

const RECORDED_CONNECTOR_CALL = {
  id: "4b83fe68-dc3b-4089-9196-0cd5536ead8e",
  actor_type: "unknown",
  actor_id: null,
  action: "connector.invoked",
  kind: "run",
  access_type: null,
  credential_origin: null,
  execution_id: "6ce0fddd-9a0e-4b5a-92c4-4bc212a5f109",
  workflow_id: null,
} as unknown as TimelineEntry;

const run = (patch: Partial<NonNullable<TimelineEntry["run"]>>) =>
  ({
    ...RECORDED_CONNECTOR_CALL,
    run: {
      execution_id: "6ce0fddd-9a0e-4b5a-92c4-4bc212a5f109",
      workflow_id: "84a01018-080d-4bc9-896a-928e7ca8d724",
      workflow_name: "Wetter abrufen",
      workflow_version_id: "b3136cb5-5c8a-4ac5-9972-7f8638805e7a",
      workflow_version: 3,
      trigger: "schedule",
      actor_type: "system",
      actor_id: null,
      ...patch,
    },
  }) as TimelineEntry;

describe("who an entry from a run acts for", () => {
  test("a connector call of a scheduled run names the schedule of its workflow", () => {
    expect(auditActorLine(run({}), identities, en)).toBe("Schedule of “Wetter abrufen”");
    expect(auditActorLine(run({}), identities, de)).toBe(
      de("audit.run.schedule", { workflow: de("audit.run.quoted", { name: "Wetter abrufen" }) }),
    );
  });

  test("a run a person started names the workflow and that person", () => {
    const started = run({ trigger: "person", actor_type: "user", actor_id: PERSON });
    expect(auditActorLine(started, identities, en)).toBe(
      "Workflow “Wetter abrufen” · started by Mike",
    );
    expect(auditActorLine(started, [], en)).toBe("Workflow “Wetter abrufen” · started by a person");
  });

  test("webhook and approval runs name what started them", () => {
    expect(auditActorLine(run({ trigger: "webhook" }), identities, en)).toBe(
      "Webhook of “Wetter abrufen”",
    );
    expect(auditActorLine(run({ trigger: "approval" }), identities, en)).toBe(
      "Approval for “Wetter abrufen”",
    );
  });

  test("the run's facts leave out access and credential origin and never say not recorded", () => {
    const facts = auditRunFacts(run({}), identities, en);
    expect(facts?.map((fact) => fact.label)).toEqual(["Who", "Actor type", "Run"]);
    expect(facts?.map((fact) => fact.value)).toEqual([
      "Schedule of “Wetter abrufen”",
      "Engine",
      "“Wetter abrufen” · version 3",
    ]);
    const german = JSON.stringify(auditRunFacts(run({}), identities, de));
    expect(german).not.toContain(de("audit.timeline.notRecorded"));
    expect(german).not.toContain(de("audit.timeline.accessType"));
    expect(german).not.toContain(de("audit.timeline.credentialOrigin"));
  });

  test("an entry outside a run keeps its recorded actor", () => {
    expect(
      auditActorLine(
        { ...RECORDED_CONNECTOR_CALL, actor_type: "user", actor_id: PERSON, run: null },
        identities,
        de,
      ),
    ).toBe("Mike");
    expect(auditRunFacts({ ...RECORDED_CONNECTOR_CALL, run: null }, identities, de)).toBeNull();
  });
});

test("engine-triggered actor copy names SubKit without changing stored facts", () => {
  const entry = run({ trigger: "engine", actor_type: "system" });
  expect(auditActorLine(entry, identities, en)).toBe(
    "Workflow “Wetter abrufen” · started by SubKit",
  );
  expect(auditActorLine(entry, identities, de)).toBe(
    de("audit.run.engine", { workflow: de("audit.run.quoted", { name: "Wetter abrufen" }) }),
  );
  expect(entry.run?.trigger).toBe("engine");
  expect(entry.run?.actor_type).toBe("system");
  expect(auditRunFacts(entry, identities, en)?.[1]?.value).toBe("Engine");
});
