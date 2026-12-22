import { expect, test } from "bun:test";
import rawCatalog from "../../journeys/catalog.json";
import { parseCatalog } from "./catalog.ts";
import {
  type DesktopRelease,
  DRIVER_ONLY_LABEL,
  desktopRetestSubject,
  isDesktopCase,
  retestPurpose,
} from "./desktop-retest.ts";

const catalog = parseCatalog(rawCatalog);
const driver = "d".repeat(40);
const fix = "f".repeat(40);
const release = (tag: string, signed: boolean, containsFix?: boolean): DesktopRelease => ({
  tag,
  commit: tag.replace(/\D/g, "").padEnd(40, "0"),
  signed,
  ...(containsFix === undefined ? {} : { containsFix }),
});

test("issue #1465: the workspace case is a Desktop-only case, a Cockpit case is not", () => {
  expect(isDesktopCase(catalog, "desktop-create-workspace-signs-in-through-browser")).toBe(true);
  expect(isDesktopCase(catalog, "cockpit-skills-inventory-name-sort-b")).toBe(false);
  expect(isDesktopCase(catalog, "no-such-case")).toBe(false);
});

test("issue #1465: purpose is driver-only only when the issue says so explicitly", () => {
  expect(retestPurpose({ labels: [DRIVER_ONLY_LABEL, "found-by-qa"], fixCommit: fix })).toEqual({
    kind: "driver-only",
  });
  expect(retestPurpose({ labels: ["found-by-qa"], fixCommit: fix })).toEqual({
    kind: "product-fix",
    fixCommit: fix,
  });
  expect(retestPurpose({ labels: ["found-by-qa"] })).toEqual({ kind: "unknown-fix" });
  expect(retestPurpose({ labels: [], fixCommit: "abc" })).toEqual({ kind: "unknown-fix" });
});

test("issue #1465: a product fix selects the newest signed release that contains it", () => {
  const decision = desktopRetestSubject({
    driverCommit: driver,
    purpose: { kind: "product-fix", fixCommit: fix },
    releases: [
      release("v14.12.5", false),
      release("v14.12.4", true, true),
      release("v14.12.3", true, false),
    ],
  });
  expect(decision).toEqual({
    kind: "selected",
    basis: "contains-fix",
    tag: "v14.12.4",
    commit: release("v14.12.4", true).commit,
    driverCommit: driver,
    fixCommit: fix,
  });
});

test("issue #1465: an older signed release never stands in for an unreleased product fix", () => {
  const decision = desktopRetestSubject({
    driverCommit: driver,
    purpose: { kind: "product-fix", fixCommit: fix },
    releases: [release("v14.12.4", true, false), release("v14.12.3", true, false)],
  });
  expect(decision).toMatchObject({
    kind: "missing",
    prerequisite: "signed-release-with-fix",
    driverCommit: driver,
  });
  if (decision.kind === "missing") {
    expect(decision.message).toContain(fix);
    expect(decision.message).toContain("v14.12.4");
  }
});

test("issue #1465: a driver-only retest uses the latest signed release", () => {
  expect(
    desktopRetestSubject({
      driverCommit: driver,
      purpose: { kind: "driver-only" },
      releases: [release("v14.12.5", false), release("v14.12.4", true, false)],
    }),
  ).toEqual({
    kind: "selected",
    basis: "driver-only",
    tag: "v14.12.4",
    commit: release("v14.12.4", true).commit,
    driverCommit: driver,
  });
});

test("issue #1465: missing fix identity and missing signed builds are named", () => {
  expect(
    desktopRetestSubject({
      driverCommit: driver,
      purpose: { kind: "unknown-fix" },
      releases: [release("v14.12.4", true, true)],
    }),
  ).toMatchObject({ kind: "missing", prerequisite: "fix-identity" });
  expect(
    desktopRetestSubject({
      driverCommit: driver,
      purpose: { kind: "driver-only" },
      releases: [release("v14.12.4", false)],
    }),
  ).toMatchObject({ kind: "missing", prerequisite: "signed-release" });
  expect(
    desktopRetestSubject({
      driverCommit: driver,
      purpose: { kind: "product-fix", fixCommit: fix },
      releases: [],
    }),
  ).toMatchObject({ kind: "missing", prerequisite: "signed-release" });
});
