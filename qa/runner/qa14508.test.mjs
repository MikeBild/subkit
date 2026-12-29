import { expect, test } from "bun:test";
import * as release from "../http-release/qa14508/cases.mjs";
import * as notifications from "../http-notifications/qa14508/cases.mjs";
import catalog from "../journeys/catalog.json";
import { germanTextLines } from "../../apps/engine/scripts/audit/german-text.ts";
import { selectedCases } from "./core/plan.ts";

const journey = (id) => catalog.journeys.find((row) => row.id === id);
const harnesses = [
  { suite: "launcher-qa14508-http-release", dir: "qa/http-release/qa14508", cases: release, criteria: [1, 2, 3] },
  { suite: "launcher-qa14508-http-notifications", dir: "qa/http-notifications/qa14508", cases: notifications, criteria: [4] },
];

for (const { suite, dir, cases, criteria } of harnesses) {
  for (const [index, id] of cases.ids.entries()) {
    test(`AC-${criteria[index]}/AC-5: ${id} is automated in the launcher suite that --only selects`, () => {
      expect(journey(id)?.status).toBe("automated");
      expect(journey(id).suite).toBe(suite);
      expect(journey(id).criteria).toEqual([cases.expected[index]]);
      expect(journey(id).source.path).toBe(`${dir}/cases.mjs`);
      expect(selectedCases(catalog, suite, { kind: "main" }, [id])).toEqual([id]);
    });

    test(`Rules: ${id} journey text is English`, () => {
      expect(germanTextLines(JSON.stringify(journey(id), null, 1))).toEqual([]);
    });
  }

  test(`Rules: ${suite} is a main launcher with a cleanup receipt and lists every case`, () => {
    const entry = catalog.suites[suite];
    expect(entry.kind).toBe("launcher");
    expect(entry.command).toEqual(["bash", `${dir}/local.sh`]);
    expect(entry.cases).toEqual(cases.ids);
    expect(entry.subjects).toContain("main");
    expect(entry.cleanupReceipt).toBe(true);
  });
}

// ---- Release distribution: an in-memory Engine, installer and release ----

const bytes = (value) => new TextEncoder().encode(value);
const PAGES = { "setup.md": "# Setup\n", "cli.md": "# CLI\n", "settings.md": "# Settings\n" };
const SKILL_MD = `# build-or-adopt\n\nreferences/setup.md        from nothing\nreferences/cli.md          every command\nreferences/settings.md     every setting\n\nSee references/cli.md again.\n`;
const MANIFEST = "abc  subkit-linux-x64\n";
const SIGNATURE = "signed-by-release-key";

function releaseWorld(faults = {}) {
  const served = (path) => {
    if (path === "/install/skill/SKILL.md")
      return faults.skillRouteMissing
        ? { status: 404, contentType: "application/json", bytes: bytes("{}") }
        : { status: 200, contentType: faults.skillAsJson ? "application/json" : "text/markdown; charset=utf-8", bytes: bytes(SKILL_MD) };
    if (path.startsWith("/llms/")) {
      const name = path.slice("/llms/".length);
      if (faults.pageMissing === name || !(name in PAGES)) return { status: 404, contentType: "application/json", bytes: bytes("{}") };
      return { status: 200, contentType: "text/markdown", bytes: bytes(PAGES[name]) };
    }
    if (path === "/install/SHA256SUMS")
      return faults.manifestMissing ? { status: 404, contentType: null, bytes: bytes("") } : { status: 200, contentType: "text/plain", bytes: bytes(faults.manifestStale ? "old  subkit-linux-x64\n" : MANIFEST) };
    if (path === "/install/SHA256SUMS.sig")
      return { status: 200, contentType: "application/octet-stream", bytes: bytes(faults.signatureStale ? "other-signature" : SIGNATURE) };
    return { status: 404, contentType: null, bytes: bytes("") };
  };
  return {
    get: async (path) => served(path),
    install: async () => {
      if (faults.scriptMissing) return { scriptStatus: 500, exit: null, stderr: "not run", tree: {}, defaults: [] };
      const tree = { "build-or-adopt/SKILL.md": bytes(faults.skillAltered ? SKILL_MD + "\nlocal edit\n" : SKILL_MD) };
      if (faults.skillNotInstalled) delete tree["build-or-adopt/SKILL.md"];
      for (const [name, text] of Object.entries(PAGES)) {
        if (faults.pageNotInstalled === name) continue;
        tree[`build-or-adopt/references/${name}`] = bytes(faults.pageAltered === name ? text + "stale\n" : faults.pageEmpty === name ? "" : text);
      }
      if (faults.extraPage) tree["build-or-adopt/references/extra.md"] = bytes("# Extra\n");
      if (faults.strayEntry) tree["other-skill/SKILL.md"] = bytes("# Other\n");
      return { scriptStatus: 200, exit: faults.installerFails ? 22 : 0, stderr: faults.installerFails ? "curl: (22)" : "", tree, defaults: faults.writesDefault ? [".claude/skills"] : [] };
    },
    download: async (name) => {
      if (faults.downloadFails) return { exit: 22, stderr: "curl: (22) 404", bytes: null };
      return { exit: 0, stderr: "", bytes: bytes(name === "SHA256SUMS" ? MANIFEST : SIGNATURE) };
    },
    verify: async (manifest, signature) => ({
      exit: new TextDecoder().decode(manifest) === MANIFEST && new TextDecoder().decode(signature) === SIGNATURE && !faults.badKey ? 0 : 1,
      stderr: "",
    }),
  };
}

const runRelease = async (index, faults) => release.judge(index, await release.exercise(index, releaseWorld(faults)));

test("AC-1: the documented reference pages are read from the served skill file, once each", () => {
  expect(release.documentedReferences(SKILL_MD)).toEqual(["setup.md", "cli.md", "settings.md"]);
  expect(release.documentedReferences("no references here")).toEqual([]);
});

for (const index of [0, 1, 2])
  test(`AC-${index + 1}: ${release.ids[index]} passes when the Engine behaves as documented`, async () => {
    const row = await runRelease(index, {});
    expect(row.status, row.actual).toBe("passed");
    expect(row.expected).toBe(release.expected[index]);
  });

const releaseFaults = [
  [0, "installerFails", true, /installer exited 22/],
  [0, "scriptMissing", true, /GET \/install\/skill answered HTTP 500/],
  [0, "writesDefault", true, /outside the override directory/],
  [0, "skillRouteMissing", true, /SKILL\.md answered HTTP 404/],
  [0, "pageNotInstalled", "cli.md", /holds the reference pages .* instead of the documented/],
  [0, "extraPage", true, /holds the reference pages .* instead of the documented/],
  [0, "pageAltered", "settings.md", /settings\.md .* differs from a direct read/],
  [0, "pageEmpty", "setup.md", /setup\.md is empty/],
  [0, "pageMissing", "cli.md", /GET \/llms\/cli\.md answered HTTP 404/],
  [1, "skillAltered", true, /differs from the read-only route/],
  [1, "skillNotInstalled", true, /has no build-or-adopt\/SKILL\.md/],
  [1, "skillAsJson", true, /content type .* instead of text\/markdown/],
  [1, "strayEntry", true, /instead of the skill folder/],
  [1, "writesDefault", true, /outside the override directory/],
  [1, "installerFails", true, /installer exited 22/],
  [2, "manifestStale", true, /served SHA256SUMS .* differs from the downloaded release/],
  [2, "signatureStale", true, /served SHA256SUMS\.sig .* differs from the downloaded release/],
  [2, "badKey", true, /does not verify with the release public key/],
  [2, "manifestMissing", true, /GET \/install\/SHA256SUMS answered HTTP 404/],
];
for (const [index, fault, value, message] of releaseFaults)
  test(`AC-${index + 1}: ${release.ids[index]} fails on ${fault}`, async () => {
    const row = await runRelease(index, { [fault]: value });
    expect(row.status).toBe("failed");
    expect(row.actual).toMatch(message);
  });

test("AC-3: a failed independent release download blocks the journey instead of failing it", async () => {
  const row = await runRelease(2, { downloadFails: true });
  expect(row.status).toBe("blocked");
  expect(row.reason).toMatch(/independent download of the release SHA256SUMS exited 22/);
});

// ---- Notification destination: an in-memory Engine for two members ----

function notificationWorld(faults = {}) {
  let sequence = 0;
  const channels = new Map();
  const rules = new Map();
  const calls = [];
  // Every answer is a copy, as over HTTP.
  const request = async (path, options = {}) => structuredClone(await answer(path, options));
  const answer = async (path, { as, method = "GET", body } = {}) => {
    calls.push({ as, method, path });
    if (as === "reader" && method !== "GET") throw new Error("the reader only reads");
    const [, , , kind, id] = path.split("/");
    const store = kind === "channels" ? channels : rules;
    if (method === "GET") {
      if (as === "operator" && !faults.operatorReads) throw new Error("the operator never reads back");
      return { status: 200, body: { items: [...store.values()] } };
    }
    if (method === "POST") {
      const row = { id: `00000000-0000-4000-8000-${String(++sequence).padStart(12, "0")}`, ...body, active: true };
      store.set(row.id, row);
      return { status: 201, body: row };
    }
    if (method === "DELETE" && kind === "rules") {
      if (faults.ruleDeleteFails) return { status: 500, body: { code: "internal" } };
      if (!faults.ruleDeleteKeepsRule) rules.delete(id);
      return { status: 200, body: { deleted: true } };
    }
    if (method === "DELETE" && kind === "channels") {
      const channel = channels.get(id);
      const referenced = [...rules.values()].some((rule) => rule.target_channel_id === channel?.channel_id && rule.target_workspace_id === channel?.workspace_id);
      if (referenced && !faults.unprotected) {
        if (faults.refusalChangesChannel) channel.active = false;
        if (faults.refusalDropsRule) rules.clear();
        return { status: faults.refusalStatus ?? 409, body: { code: "conflict", message: "channel_in_use" } };
      }
      if (faults.alwaysRefused) return { status: 409, body: { code: "conflict", message: "channel_in_use" } };
      if (!faults.deleteKeepsChannel) channels.delete(id);
      if (faults.unprotected && referenced) rules.clear();
      return { status: 200, body: { deleted: true } };
    }
    return { status: 404, body: { code: "not_found" } };
  };
  return { ports: { request }, calls };
}

const runNotifications = async (faults) => {
  const world = notificationWorld(faults);
  return { row: notifications.judge(0, await notifications.exercise(0, world.ports)), calls: world.calls };
};

test("AC-4: engine-http-channel-protects-destination-with-rule passes when the destination is protected until its rule is gone", async () => {
  const { row, calls } = await runNotifications({});
  expect(row.status, row.actual).toBe("passed");
  expect(row.expected).toBe(notifications.expected[0]);
  expect(calls.filter((call) => call.method === "GET").every((call) => call.as === "reader")).toBe(true);
  expect(calls.filter((call) => call.method !== "GET").every((call) => call.as === "operator")).toBe(true);
});

const notificationFaults = [
  ["unprotected", true, /answered HTTP 200 .* instead of 409/],
  ["refusalStatus", 500, /answered HTTP 500 .* instead of 409/],
  ["refusalChangesChannel", true, /destination changed after the refused delete/],
  ["refusalDropsRule", true, /rule gone after the refused delete/],
  ["ruleDeleteFails", true, /deleting the rule answered HTTP 500/],
  ["ruleDeleteKeepsRule", true, /still finds the rule after it was deleted/],
  ["alwaysRefused", true, /without a rule answered HTTP 409 .* instead of 200/],
  ["deleteKeepsChannel", true, /still finds the destination after it was deleted/],
];
for (const [fault, value, message] of notificationFaults)
  test(`AC-4: engine-http-channel-protects-destination-with-rule fails on ${fault}`, async () => {
    const { row } = await runNotifications({ [fault]: value });
    expect(row.status).toBe("failed");
    expect(row.actual).toMatch(message);
  });
