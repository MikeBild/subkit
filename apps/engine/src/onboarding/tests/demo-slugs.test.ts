import { expect, test } from "bun:test";
import { STARTER_DEMO_SLUGS } from "@shared/setup-jobs.ts";
import { DEMO_WORKFLOWS } from "../demo-seed.ts";

test("the Cockpit knows every starter demo the setup seeds", () => {
  expect(DEMO_WORKFLOWS.map((spec) => spec.slug)).toEqual([...STARTER_DEMO_SLUGS]);
});
