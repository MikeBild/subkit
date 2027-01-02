import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join, resolve } from "node:path";

// Loaded by address: the Cockpit's own path aliases do not exist in the type program of `qa/`.
const { addressProblem } = await import(
  new URL("../../apps/cockpit/src/lib/connector-address.ts", import.meta.url).href
);

const ROOT = resolve(import.meta.dir, "../..");
const harness = readFileSync(join(ROOT, "qa/exploratory/connectors/cases.mjs"), "utf8");

test("bug #1799: connector-maintenance never combines a definition file with options the CLI then ignores", () => {
  const patches = [...harness.matchAll(/cli\(\['patch',.*\]\);/g)].map(([call]) => call);
  expect(patches.length).toBeGreaterThan(0);
  // `connectors patch --file` sends the file alone.
  expect(
    patches.filter(
      (call) => call.includes("'--file'") && /'--(?:name|description|category)'/.test(call),
    ),
  ).toEqual([]);
});

test("bug #1799: the address connector-maintenance enters as invalid is one the Cockpit refuses", () => {
  const validation = harness.slice(harness.indexOf("'cockpit-validate-invalid-address'"));
  const [, address] = /#connector-edit-address'\)\.fill\('([^']+)'\)/.exec(validation) ?? [];
  expect(address).toBeDefined();
  expect(addressProblem(address ?? "")).toBe("create.connector.addressInvalid");
});
