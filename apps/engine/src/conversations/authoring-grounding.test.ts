import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { ingestDocs, searchDocs } from "../docs-ingestion/service.ts";
import { createDocsTestCtx, type DocsTestCtx } from "../docs-ingestion/tests/setup.ts";
import { ensureTestConfig } from "../test-helpers/test-config.ts";
import { type GroundedConnector, loadDocsExcerpt } from "./authoring-grounding.ts";
import type { ToolContext } from "./tools/index.ts";

let docsCtx: DocsTestCtx;

beforeAll(async () => {
  await ensureTestConfig();
  docsCtx = await createDocsTestCtx("authoring-grounding");
  await ingestDocs(
    {
      tenant_id: docsCtx.tenantId,
      connector_id: docsCtx.connectorId,
      input: {
        source_type: "markdown",
        content:
          "# Local eval mail sink\n\n## POST /mail-sink\n\nPOST /mail-sink requires recipient, subject, and body. It returns 200 accepted.",
      },
    },
    docsCtx.testDb.db,
  );
});

afterAll(async () => {
  await docsCtx?.cleanup();
});

describe("loadDocsExcerpt", () => {
  test("falls back to connector identity and includes a documented POST operation", async () => {
    const connector: GroundedConnector = {
      id: docsCtx.connectorId,
      slug: "eval-local-mail-sink",
      display_name: "Local eval mail sink",
      driver: "http",
      base_url: "http://demo-api:8080",
      auth_type: "none",
      description: null,
      self_description: null,
    };
    const hits = await searchDocs(
      { tenant_id: docsCtx.tenantId, connector_id: docsCtx.connectorId, query: "recipient" },
      docsCtx.testDb.db,
    );
    expect(hits.length).toBeGreaterThan(0);
    const excerpt = await loadDocsExcerpt(
      { tenant_id: docsCtx.tenantId, db: docsCtx.testDb.db } as ToolContext,
      "author tomorrow's Berlin weather report",
      connector,
    );
    expect(excerpt.join("\n")).toContain("POST /mail-sink");
  });
});
