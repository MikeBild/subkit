import { describe, expect, test } from "bun:test";
import { type Catalog, parseCatalog } from "./catalog.ts";
import { unplannedJourneys } from "./plan.ts";
import { mainTag, type Subject, validateSubject } from "./subject.ts";

const suite = (cases: string[], extra: Partial<Catalog["suites"][string]> = {}) => ({
  kind: "receipt" as const,
  platform: "linux-x64" as const,
  command: ["bash", "qa/x/run.sh"],
  budgetMinutes: 10,
  subjects: ["main", "release"] as ("main" | "release")[],
  cases,
  ...extra,
});

const catalog: Catalog = parseCatalog({
  schemaVersion: 1,
  product: "MikeBild/subkit",
  suites: {
    "http-a": suite(["a-one", "d-linux"]),
    "desktop-nightly": suite(["d-signin", "d-pinned"], {
      kind: "desktop",
      platform: "macos-arm64",
    }),
  },
  journeys: [
    { id: "a-one", surface: "http", status: "automated", suite: "http-a" },
    { id: "d-linux", surface: "desktop", status: "automated", suite: "http-a" },
    { id: "d-signin", surface: "desktop", status: "automated", suite: "desktop-nightly" },
    {
      id: "d-pinned",
      surface: "desktop",
      status: "automated",
      suite: "desktop-nightly",
      releaseTarget: { tag: "v1.0.0", commit: "c".repeat(40) },
    },
    { id: "d-tray-chat", surface: "desktop", status: "spec-only" },
    { id: "h-spec", surface: "http", status: "spec-only" },
  ],
});

const subject: Subject = validateSubject({
  kind: "main",
  tag: mainTag("14.17.0", "a".repeat(40)),
  version: "14.17.0",
  commit: "a".repeat(40),
  engineImage: "subkit-qa-subject:main",
  artifactSha256: "b".repeat(64),
  assetsDir: "/tmp/subject",
  assetDigests: {},
});

describe("bug #1611: every requested journey appears in the report", () => {
  test("a requested spec-only desktop journey gets a not_run row on the macOS run", () => {
    expect(unplannedJourneys(catalog, "macos-arm64", subject, ["d-signin", "d-tray-chat"])).toEqual(
      [
        {
          id: "d-tray-chat",
          status: "not_run",
          reason: "not automated (catalog status spec-only)",
        },
      ],
    );
  });

  test("a requested journey no suite runs for this subject gets a not_run row", () => {
    expect(unplannedJourneys(catalog, "macos-arm64", subject, ["d-pinned"])).toEqual([
      { id: "d-pinned", status: "not_run", reason: "no suite runs it for this subject" },
    ]);
  });

  test("each unplanned journey is reported once, by the run on its own platform", () => {
    const only = ["d-tray-chat", "h-spec"];
    expect(unplannedJourneys(catalog, "linux-x64", subject, only).map((row) => row.id)).toEqual([
      "h-spec",
    ]);
    expect(unplannedJourneys(catalog, "macos-arm64", subject, only).map((row) => row.id)).toEqual([
      "d-tray-chat",
    ]);
  });

  test("journeys a suite runs, suite names and an empty selection add no row", () => {
    expect(
      unplannedJourneys(catalog, "macos-arm64", subject, ["d-signin", "d-linux", "http-a"]),
    ).toEqual([]);
    expect(unplannedJourneys(catalog, "linux-x64", subject, ["a-one", "d-linux"])).toEqual([]);
    expect(unplannedJourneys(catalog, "macos-arm64", subject, undefined)).toEqual([]);
    expect(unplannedJourneys(catalog, "macos-arm64", subject, [])).toEqual([]);
  });
});
