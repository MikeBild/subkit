import assert from "node:assert/strict";
import { AIRTABLE_INVENTORY_CASE_IDS, receiptFromObservations } from "./airtable-receipt.mjs";

const sourceIds = [
  "choose-exact-inventory-destination",
  "amend-quantity-preserve-sibling-fields",
  "find-filtered-inventory-across-pages",
  "remove-only-obsolete-item",
];
const stock = {
  id: sourceIds[0], expected: "stock outcome", status: "passed", actual: { record: "rec-one" },
  measurements: [{ variant: "shipped", recipe: "list-bases", execution_outcome: { kind: "succeeded" }, requests: [{ status: 200 }] }],
};
const configured = (id) => ({
  id, expected: "configured outcome", status: "passed_with_explicit_configuration", actual: { record: id },
  measurements: [
    { variant: "shipped", recipe: "stock", execution_outcome: { kind: "failed" }, requests: [{ status: 401 }] },
    { variant: "bound", recipe: "stock", execution_id: "run-" + id, requests: [{ status: 200 }] },
  ],
});
const report = receiptFromObservations({
  release: "v12.1.6",
  cases: [stock, ...sourceIds.slice(1).map(configured)],
});
assert.equal(report.cases.length, 5);
assert.deepEqual(new Set(report.cases.map((row) => row.id)), AIRTABLE_INVENTORY_CASE_IDS);
assert.equal(report.cases[0].id, "airtable-inventory-select-destination-and-create");
assert.equal(report.cases[0].steps[0].actual.classification, "stock_observed");
assert.equal(report.cases[0].steps[1].actual.classification, "stock_recipe_independent_readback");
assert.equal(report.cases[1].steps[0].status, "failed");
const stockSuite = report.cases.find((row) => row.id === "airtable-inventory-use-unchanged-published-recipes");
assert.equal(stockSuite.status, "failed");
assert.equal(stockSuite.steps[0].status, "failed");
assert.throws(
  () => receiptFromObservations({ release: "v12.1.6", cases: [stock] }),
  /unexpected Airtable source case count/,
);

const heldWrite = {
  variant: "shipped", recipe: "create-record",
  execution_outcome: { kind: "held" }, requests: [],
};
const mixedCases = sourceIds.map(configured);
mixedCases[0].measurements.push(heldWrite);
const mixed = receiptFromObservations({ release: "v12.2.0", cases: mixedCases });
assert.equal(mixed.release, "v12.2.0");
assert.equal(mixed.cases.at(-1).status, "failed", "a held write cannot mask a recorded HTTP 401");
const incomplete = sourceIds.map((id) => ({ ...stock, id }));
const partial = receiptFromObservations({ release: "v12.2.0", cases: incomplete });
assert.equal(partial.cases.at(-1).status, "inconclusive", "one observed recipe cannot establish all seven work");
