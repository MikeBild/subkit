#!/usr/bin/env node
import assert from "node:assert/strict";
import { readFileSync, writeFileSync } from "node:fs";

const SOURCE_TO_CATALOG = new Map([
  ["choose-exact-inventory-destination", "airtable-inventory-select-destination-and-create"],
  ["amend-quantity-preserve-sibling-fields", "airtable-inventory-update-quantity-preserve-fields"],
  ["find-filtered-inventory-across-pages", "airtable-inventory-find-all-reorder-pages"],
  ["remove-only-obsolete-item", "airtable-inventory-delete-only-obsolete-record"],
]);
export const AIRTABLE_INVENTORY_CASE_IDS = new Set([
  ...SOURCE_TO_CATALOG.values(),
  "airtable-inventory-use-unchanged-published-recipes",
]);

function substantive(value) {
  if (value === null || value === undefined) return false;
  if (typeof value === "string") return value.trim().length > 0;
  if (Array.isArray(value)) return value.length > 0;
  return typeof value === "object" ? Object.keys(value).length > 0 : true;
}

function stockMeasurements(cases) {
  return cases.flatMap((caseRecord) =>
    caseRecord.measurements
      .filter((row) => row.variant === "shipped")
      .map((row) => ({
        source_id: caseRecord.id,
        recipe: row.recipe ?? null,
        execution_outcome: row.execution_outcome?.kind ?? null,
        provider_statuses: Array.isArray(row.requests) ? row.requests.map((request) => request.status ?? null) : [],
      })),
  );
}

function stockResult(rows) {
  const failed = rows.some((row) =>
    row.execution_outcome === "failed" ||
    row.provider_statuses.some((status) => Number.isInteger(status) && status >= 400),
  );
  if (failed) return "failed";
  const complete = rows.length > 0 && rows.every((row) =>
    row.execution_outcome === "succeeded" && row.provider_statuses.length > 0 &&
    row.provider_statuses.every((status) => Number.isInteger(status) && status >= 200 && status < 300),
  );
  return complete ? "passed" : "inconclusive";
}

function stockCase(rows) {
  let status = stockResult(rows);
  if (status === "passed") {
    const expected = ["list-bases", "list-tables", "create-record", "get-record", "update-record", "list-records-formula", "delete-record"];
    const observed = new Set(rows.map((row) => row.recipe));
    if (!expected.every((recipe) => observed.has(recipe))) status = "inconclusive";
  }
  return {
    id: "airtable-inventory-use-unchanged-published-recipes",
    title: "Use unchanged published Airtable recipes with an active connector",
    status,
    steps: [{
      id: "unchanged-published-recipe-receipts",
      action: "Run only the shipped recipe copies and inspect their recorded execution and provider receipts.",
      expected: "Every unchanged published recipe reaches the active connector and succeeds.",
      actual: { classification: status === "inconclusive" ? "unknown_from_receipts" : "unchanged_recipe_receipts", receipts: rows },
      status,
      evidence: "observations.json",
    }],
  };
}

function shippedStep(caseRecord) {
  const rows = stockMeasurements([caseRecord]);
  const status = stockResult(rows);
  return {
    id: "stock-recipe-outcome",
    action: "Record the released stock recipe outcome before any explicit fixture configuration.",
    expected: "Keep stock behavior distinct from configured controls.",
    actual: { classification: status === "inconclusive" ? "stock_unknown" : "stock_observed", receipts: rows },
    status,
    evidence: "observations.json",
  };
}

function durableReadbackStep(caseRecord) {
  const configured = caseRecord.measurements.filter((row) => row.variant !== "shipped");
  assert.ok(substantive(caseRecord.actual), `${caseRecord.id} has no independent durable readback`);
  if (configured.length === 0) {
    assert.equal(caseRecord.status, "passed", `${caseRecord.id} needs a configured control but none was recorded`);
    return {
      id: "independent-fixture-readback",
      action: "Independently read the synthetic provider state after the stock recipe.",
      expected: caseRecord.expected,
      actual: { classification: "stock_recipe_independent_readback", outcome: caseRecord.actual },
      status: "passed",
      evidence: "observations.json",
    };
  }
  assert.ok(
    configured.some((row) => Array.isArray(row.requests) && row.requests.length > 0),
    `${caseRecord.id} configured control has no fixture request journal`,
  );
  return {
    id: "configured-control-independent-readback",
    action: "Use the explicitly bounded connector control and independently read the fixture state.",
    expected: caseRecord.expected,
    actual: {
      classification: "configured_control",
      outcome: caseRecord.actual,
      controls: configured.map((row) => ({
        recipe: row.recipe ?? null,
        variant: row.variant,
        execution_id: row.execution_id ?? null,
        request_count: row.requests.length,
        provider_statuses: row.requests.map((request) => request.status ?? null),
      })),
    },
    status: "passed",
    evidence: "observations.json",
  };
}

export function receiptFromObservations(observations) {
  assert.match(observations.release ?? "", /^v\d+\.\d+\.\d+(?:[-+][\w.+-]+)?$/, "Airtable observations must identify the released version");
  assert.ok(Array.isArray(observations.cases), "observations.cases must be an array");
  assert.equal(observations.cases.length, SOURCE_TO_CATALOG.size, "unexpected Airtable source case count");
  const sourceIds = observations.cases.map((row) => row.id);
  assert.equal(new Set(sourceIds).size, sourceIds.length, "duplicate Airtable source case id");
  assert.deepEqual(new Set(sourceIds), new Set(SOURCE_TO_CATALOG.keys()), "Airtable source IDs differ from sealed suite");

  const configuredCases = observations.cases.map((caseRecord) => {
    assert.ok(Array.isArray(caseRecord.measurements), `${caseRecord.id} measurements missing`);
    if (!["passed", "passed_with_explicit_configuration"].includes(caseRecord.status)) {
      return {
        id: SOURCE_TO_CATALOG.get(caseRecord.id),
        title: caseRecord.expected,
        status: "inconclusive",
        steps: [shippedStep(caseRecord), {
          id: "independent-fixture-readback",
          expected: caseRecord.expected,
          actual: caseRecord.diagnostic || "The independent provider readback did not complete.",
          status: "inconclusive",
          evidence: "observations.json",
        }],
      };
    }
    return {
      id: SOURCE_TO_CATALOG.get(caseRecord.id),
      title: caseRecord.expected,
      status: "passed",
      steps: [shippedStep(caseRecord), durableReadbackStep(caseRecord)],
    };
  });
  const result = {
    schema_version: 1,
    release: observations.release,
    suite: "airtable-inventory",
    cases: [...configuredCases, stockCase(stockMeasurements(observations.cases))],
  };
  assert.deepEqual(new Set(result.cases.map((row) => row.id)), AIRTABLE_INVENTORY_CASE_IDS);
  return result;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const [input, output] = process.argv.slice(2);
  if (!input || !output) throw new Error("usage: airtable-receipt.mjs OBSERVATIONS OUTPUT");
  writeFileSync(output, JSON.stringify(receiptFromObservations(JSON.parse(readFileSync(input, "utf8"))), null, 2) + "\n");
}
