import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { normalizeEngineUrl } from "../../apps/clipper/src/clipper.ts";
import { copy } from "../../apps/clipper/src/i18n.ts";
import { BASIS, DE, EN } from "../exploratory/clipper-nightly/documented.mjs";

const root = resolve(import.meta.dir, "../..");
const read = (path: string) => readFileSync(join(root, path), "utf8");
const guide = read("apps/engine/src/http/reference/web-clipper.en.md").split("\n");
const catalog = JSON.parse(read("qa/journeys/catalog.json")) as {
  suites: Record<string, { cases: string[] }>;
  journeys: { suite?: string; criteria?: string[] }[];
};

test("every journey quotes sentences of the current guide", () => {
  expect(Object.keys(BASIS).sort()).toEqual(
    [...(catalog.suites["clipper-nightly"]?.cases ?? [])].sort(),
  );
  const missing = Object.entries(BASIS).flatMap(([id, quotes]) =>
    quotes
      .filter((quote) => !guide.some((line) => line.includes(quote)))
      .map((quote) => [id, quote]),
  );
  expect(missing).toEqual([]);
});

test("the expected messages are the ones the Clipper shows", () => {
  expect(EN).toMatchObject({
    permissionDenied: copy.en.permissionDenied,
    connectionVerified: copy.en.connectionVerified,
    invalidEngine: copy.en.invalidEngine,
    retryPending: copy.en.retryPending,
    needsSettings: copy.en.needsSettings,
    missingWrite: copy.en.missingIntakeWritePermission,
    categoryMessages: [copy.en.destinationUnavailable, copy.en.categoryRequired],
    notKnowledge: copy.en.notKnowledge,
    tryAgain: copy.en.retry,
  });
  expect(DE).toMatchObject({ connectionVerified: copy.de.connectionVerified, save: copy.de.save });
});

test("every address the journey expects to be refused is refused by the Clipper", () => {
  const suite = read("qa/exploratory/clipper-nightly/suite.mjs");
  const engineOrigin = "https://127.0.0.1:4443";
  const host = "127.0.0.1:4443";
  const refused = [
    ["query", `${engineOrigin}/?team=qa`],
    ["fragment", `${engineOrigin}/#team`],
    ["credentials", `https://qa:synthetic@${host}`],
    ["protocol", `ftp://${host}`],
  ] as const;
  for (const [kind, address] of refused) {
    expect(suite).toContain(`['${kind}', `);
    expect(() => normalizeEngineUrl(address), kind).toThrow();
  }
  expect(suite).toContain("soft(after.status === EN.invalidEngine,");
  expect(suite).toContain("prompt.status === 'counted' && prompt.promptCount === 0");
});

test("the catalog criteria quote no message the Clipper no longer shows", () => {
  const criteria = catalog.journeys
    .filter((journey) => journey.suite === "clipper-nightly")
    .flatMap((journey) => journey.criteria ?? [])
    .join("\n");
  for (const removed of [
    "HTTP on localhost",
    "lacks intake:",
    "Set an engine address",
    "7. Allow access",
    "paste the key again",
  ])
    expect(criteria).not.toContain(removed);
  for (const shown of [EN.invalidEngine, EN.missingWrite, EN.needsSettings, EN.permissionDenied])
    expect(criteria).toContain(shown as string);
});
