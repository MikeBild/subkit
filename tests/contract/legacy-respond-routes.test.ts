import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = dirname(dirname(dirname(fileURLToPath(import.meta.url))));

const SCANNED_ROOTS = [
  "apps/cockpit/src/",
  "apps/desktop/src/",
  "apps/engine/eval/",
  "apps/engine/src/",
  "apps/subkit/src/",
  "packages/",
  "qa/",
];

const SOURCE = /\.(?:ts|tsx|mjs|js)$/;

const TEST_OR_GENERATED = /(?:\.test\.|\/tests?\/|\/__tests__\/|openapi[^/]*\.d\.ts$)/;

const ROUTE_OWNERS = new Set([
  "apps/engine/src/http/routes/conversations/elicitations.ts",
  "apps/engine/src/http/routes/conversations/index.ts",
]);

const LEGACY_RESPOND = /(?:elicitations|tool-calls)\\?\/.{0,80}?respond/;

function trackedFiles(): string[] {
  const listing = Bun.spawnSync(["git", "ls-files", "-z", ...SCANNED_ROOTS], { cwd: root });
  if (listing.exitCode !== 0) throw new Error(`git ls-files failed: ${listing.stderr.toString()}`);
  return listing.stdout
    .toString()
    .split("\0")
    .filter((path) => path.length > 0);
}

function firstPartySources(): string[] {
  return trackedFiles().filter(
    (path) => SOURCE.test(path) && !TEST_OR_GENERATED.test(path) && !ROUTE_OWNERS.has(path),
  );
}

describe("first-party callers answer a card through cards/act", () => {
  const sources = firstPartySources();

  test("the scan covers every client", () => {
    expect(sources).toContain("apps/cockpit/src/api/client.ts");
    expect(sources).toContain("apps/subkit/src/engine-client/conversations.ts");
    expect(sources).toContain("apps/desktop/src/shared/local/live-confirmations.ts");
    expect(sources).toContain("apps/engine/eval/live-authoring.ts");
    expect(sources).toContain("apps/engine/src/api/operations/vault-payments.ts");
    expect(sources.some((path) => path.startsWith("qa/"))).toBe(true);
  });

  test("the pattern recognises every spelling of the deprecated routes", () => {
    for (const spelling of [
      "/v1/conversations/c-1/elicitations/e-1/respond",
      "/v1/conversations/{id}/tool-calls/{tool_call_id}/respond",
      String.raw`/\/elicitations\/[^/]+\/respond$/`,
      "route + '/elicitations/' + id + '/respond'",
      "'**/elicitations/*/respond'",
    ])
      expect(LEGACY_RESPOND.test(spelling)).toBe(true);
    expect(LEGACY_RESPOND.test("/v1/conversations/{id}/cards/{card_id}/act")).toBe(false);
  });

  test("no first-party source calls the deprecated respond routes", () => {
    const callers = sources.filter((path) =>
      LEGACY_RESPOND.test(readFileSync(join(root, path), "utf8")),
    );
    expect(callers).toEqual([]);
  });
});
