import { describe, expect, test } from "bun:test";
import { workflowChain } from "@/features/workflows";
import { stepDefinitionsOf } from "@/features/workflows/model";
import { runStepVocabulary } from "@/features/workflows/model/run-step-vocabulary";
import { type Translate, translate } from "@/lib/i18n";
import { auditStepLabels } from "./audit-steps";

const t: Translate = (key, params) => translate("de", key, params);

const RECORDED_STEPS = [
  { step_key: "next_edit", kind: "request", request_meta: { connector: { connector_id: "c-1" } } },
  { step_key: "pending", kind: "transform", request_meta: null },
  { step_key: "route_pending", kind: "branch", request_meta: null },
];

const DAG = {
  steps: [
    { id: "next_edit", kind: "request", connector_id: "c-1", method: "GET", path: "/edits" },
    { id: "pending", kind: "transform", expression: "$" },
    { id: "route_pending", kind: "branch", branches: [] },
  ],
};

const connectorNames = new Map([["c-1", "Notion"]]);

describe("audit step chain", () => {
  test("names each recorded step like the run page and the flow diagram, never by its id", () => {
    const vocabulary = runStepVocabulary(
      { definitions: stepDefinitionsOf(DAG), connectorNames, serviceOf: () => null },
      t,
    );
    const labels = auditStepLabels(RECORDED_STEPS, vocabulary);
    expect(labels).toEqual([
      { key: "next_edit", label: "Notion", role: "read" },
      { key: "pending", label: "Code", role: "compute" },
      { key: "route_pending", label: "Verzweigung", role: "compute" },
    ]);
    const flow = workflowChain(
      {
        steps: DAG.steps,
        connector_references: [{ connector_id: "c-1", name: "Notion" }],
      } as unknown as Parameters<typeof workflowChain>[0],
      "",
      t,
    ).slice(1);
    expect(flow.map((step) => step.label)).toEqual(labels.map((label) => label.label));
    expect(RECORDED_STEPS.map((step) => vocabulary.nameOf(step))).toEqual(
      labels.map((label) => label.label),
    );
  });

  test("without the run's workflow version every step still reads as its kind", () => {
    const vocabulary = runStepVocabulary(
      { definitions: new Map(), connectorNames: new Map(), serviceOf: () => null },
      t,
    );
    expect(auditStepLabels(RECORDED_STEPS, vocabulary).map((label) => label.label)).toEqual([
      "Dienst abfragen",
      "Umwandeln",
      "Verzweigung",
    ]);
  });
});
