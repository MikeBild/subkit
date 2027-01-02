import { afterEach, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { latestReports } from "../journey-reports.ts";

const roots: string[] = [];

function downloaded(...files: string[]): string {
  const root = mkdtempSync(join(tmpdir(), "journey-reports-"));
  roots.push(root);
  for (const file of files) {
    mkdirSync(dirname(join(root, file)), { recursive: true });
    writeFileSync(join(root, file), "[]");
  }
  return root;
}

afterEach(() => {
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
});

test("the only artifact of a run lies directly in the download folder", () => {
  const root = downloaded("reports.json", "desktop-nightly/evidence/receipts.json");
  expect(latestReports(root)).toEqual([join(root, "reports.json")]);
});

test("several artifacts give the latest report of each shard", () => {
  const root = downloaded(
    "journeys-linux-1-attempt-1/reports.json",
    "journeys-linux-1-attempt-2/reports.json",
    "journeys-desktop-attempt-1/reports.json",
  );
  expect(latestReports(root).sort()).toEqual([
    join(root, "journeys-desktop-attempt-1/reports.json"),
    join(root, "journeys-linux-1-attempt-2/reports.json"),
  ]);
});

test("a shard without its report is an error", () => {
  const root = downloaded("journeys-linux-1-attempt-1/evidence/receipts.json");
  expect(() => latestReports(root)).toThrow("Missing journey report");
});

test("an unknown folder is an error", () => {
  const root = downloaded("evidence/receipts.json");
  expect(() => latestReports(root)).toThrow("Unexpected journey artifact layout");
});
