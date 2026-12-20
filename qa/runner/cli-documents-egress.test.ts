import { expect, test } from "bun:test";
import { readFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";

// Since #1436 GET /v1/files/{id}/content answers API-key callers under the
// workspace Egress rule (default Ask = 409 approval_required). The CLI
// workflow harness reads uploaded bytes back with an API key, so it must allow
// workspace Egress the way a person does before any scenario downloads.
const harness = "qa/cli/workflow-operations/journey.mjs";
const helperImport =
  /import\s*\{\s*allowWorkspaceEgressWithKey\s*\}\s*from\s*'([^']*workspace-egress\.mjs)';/;

test("bug #1569: the CLI workflow harness imports the shared workspace Egress helper", async () => {
  const source = await readFile(harness, "utf8");
  const specifier = source.match(helperImport)?.[1];
  expect(specifier).toBeDefined();
  const helper = await import(resolve(dirname(harness), specifier as string));
  expect(typeof helper.allowWorkspaceEgressWithKey).toBe("function");
});

test("bug #1569: the harness allows workspace Egress with the operator key before any scenario runs", async () => {
  const source = await readFile(harness, "utf8");
  const operatorKey = source.indexOf("admin = person.plaintext_key;");
  const allow = source.indexOf("await allowWorkspaceEgressWithKey(base, admin);");
  const firstScenario = source.indexOf("if (env.QA_CLI_OPERATIONS_SCENARIO === 'abort')");
  expect(operatorKey).toBeGreaterThan(-1);
  expect(firstScenario).toBeGreaterThan(-1);
  expect(allow).toBeGreaterThan(operatorKey);
  expect(allow).toBeLessThan(firstScenario);
});

test("bug #1569: the download journey keeps its HTTP readback and byte-hash comparison", async () => {
  const documents = await readFile("qa/cli/workflow-operations/documents.mjs", "utf8");
  expect(documents).toContain("assert.equal(reply.status, 200);");
  expect(documents).toContain(
    "assert.equal(digest(Buffer.from(await reply.arrayBuffer())), digest(bytes));",
  );
});
