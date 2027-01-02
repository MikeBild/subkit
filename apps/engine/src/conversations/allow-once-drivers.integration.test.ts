import { afterAll, beforeAll, expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { and, desc, eq } from "drizzle-orm";
import { _resetConfigForTests, loadConfig, setConfigKey } from "../config/loader.ts";
import { closeAllPools } from "../connectors/drivers/postgres.ts";
import { getConnectorForEnvironment } from "../connectors/service.ts";
import { upsertCredential } from "../credentials/service.ts";
import {
  auditLog,
  connectors,
  executionSteps,
  executions,
  toolApprovals,
} from "../db/schema/index.ts";
import { capturePreparedWorkflowReferences } from "../execution/prepared-workflow-references.ts";
import { assertToolApprovalDispatch } from "../execution/tool-approval-dispatch.ts";
import type { PreparedOperation } from "../execution/types.ts";
import { jsonResponse } from "../test-helpers/mock-http.ts";
import { startTestSftpServer } from "../test-helpers/sftp-server.ts";
import { decryptPreview } from "../tools/approval-portal.ts";
import { authorityConnectorDigest } from "../workflows/authority-configuration.ts";
import { WorkflowDefSchema } from "../workflows/types.ts";
import {
  actorId,
  fixture,
  remote,
  tdb,
  useConversationRunAdmissionSetup,
} from "./conversation-run-admission-fixtures.ts";

useConversationRunAdmissionSetup();

let configDir: string;

beforeAll(async () => {
  configDir = mkdtempSync(join(tmpdir(), "subkit-allow-once-"));
  _resetConfigForTests();
  await loadConfig({
    env: { NODE_ENV: "test", DATABASE_URL: tdb.url },
    configPathOverride: join(configDir, "subkit.config.json"),
  });
  await setConfigKey("egress.provider_hosts_extra", ["127.0.0.1"], { force: true });
  await tdb.pool.query("CREATE TABLE public.allow_once (run text NOT NULL, note text NOT NULL)");
});

afterAll(async () => {
  await closeAllPools();
  _resetConfigForTests();
  rmSync(configDir, { recursive: true, force: true });
});

type Connector = typeof connectors.$inferSelect;

async function connector(values: Omit<typeof connectors.$inferInsert, "display_name">) {
  const [row] = await tdb.db
    .insert(connectors)
    .values({ ...values, display_name: values.slug })
    .returning();
  if (!row) throw new Error("missing connector");
  return row;
}

const INSERT = "INSERT INTO public.allow_once (run, note) VALUES ($1, $2)";

async function sqlFixture(
  run: string,
  options: {
    also?: boolean;
    note?: string;
    lookup?: boolean;
  } = {},
) {
  let store: Connector | undefined;
  const f = await fixture({
    steps: async (tenantId) => {
      store = await connector({
        tenant_id: tenantId,
        slug: "orders-db",
        driver: "postgres",
        environment: "dev",
        auth_type: "none",
        base_url: tdb.url,
        dsn: tdb.url,
        config: {},
      });
      const note = options.lookup ? "${scope.lookup.data.note}" : (options.note ?? "reviewed");
      return [
        ...(options.lookup
          ? [{ id: "lookup", kind: "request", method: "GET", url: `${remote.baseUrl}/note` }]
          : []),
        {
          id: "save",
          kind: "request",
          protocol: "sql",
          method: "INSERT",
          connector_id: store.id,
          sql: {
            query: INSERT,
            params: [run, options.also ? "first" : note],
            ...(options.also ? { also: [{ query: INSERT, params: [run, note] }] } : {}),
          },
          ...(options.lookup ? { depends_on: ["lookup"] } : {}),
        },
      ];
    },
  });
  if (!store) throw new Error("missing store");
  return { ...f, store };
}

async function saved(run: string): Promise<string[]> {
  const result = await tdb.pool.query(
    "SELECT note FROM public.allow_once WHERE run = $1 ORDER BY note",
    [run],
  );
  return result.rows.map((row: { note: string }) => row.note);
}

async function reviews(tenantId: string) {
  const [approval] = await tdb.db
    .select()
    .from(toolApprovals)
    .where(eq(toolApprovals.tenant_id, tenantId))
    .orderBy(desc(toolApprovals.created_at))
    .limit(1);
  return (approval && decryptPreview(approval)?.prepared_workflow?.request_reviews) ?? [];
}

async function denials(tenantId: string) {
  const rows = await tdb.db
    .select({ reason: auditLog.reason })
    .from(auditLog)
    .where(and(eq(auditLog.tenant_id, tenantId), eq(auditLog.action, "approval.dispatch_denied")));
  return rows.map((row) => row.reason);
}

test("allowing a SQL write once runs exactly the statement that was shown", async () => {
  const f = await sqlFixture("shown");
  await f.runTool("synthetic");
  expect(await saved("shown")).toEqual([]);
  const [review] = await reviews(f.tenant.id);
  expect(review?.step).toBe("save");
  expect(review?.method).toBe("INSERT");
  expect(review?.url).toStartWith("postgresql://");
  expect(review?.url).not.toContain("@");
  expect(review?.opaque_payload_omitted).toBe(false);
  expect(JSON.parse(review?.redacted_request_json ?? "{}")).toMatchObject({
    query: INSERT,
    params: ["shown", "reviewed"],
  });
  const result = await f.confirmPrepared();
  expect(result.synthetic_result?.ok).toBe(true);
  expect(await saved("shown")).toEqual(["reviewed"]);
  await f.runTool("synthetic");
  expect(await saved("shown")).toEqual(["reviewed"]);
});

test("allowing a SQL transaction once shows and runs every statement", async () => {
  const f = await sqlFixture("transaction", { also: true, note: "second" });
  await f.runTool("synthetic");
  const [review] = await reviews(f.tenant.id);
  expect(JSON.parse(review?.redacted_request_json ?? "{}")).toMatchObject({
    params: ["transaction", "first"],
    also: [{ query: INSERT, params: ["transaction", "second"] }],
    transaction: true,
  });
  expect((await f.confirmPrepared()).synthetic_result?.ok).toBe(true);
  expect(await saved("transaction")).toEqual(["first", "second"]);
});

for (const also of [false, true]) {
  test(`a SQL value that changed after the confirmation is refused${also ? " in a later statement" : ""}`, async () => {
    const run = `changed-${also}`;
    let note = "reviewed";
    remote.setHandler((_, response) => jsonResponse(response, 200, { note }));
    try {
      const f = await sqlFixture(run, { lookup: true, also });
      await f.runTool("synthetic");
      note = "changed";
      expect((await f.confirmPrepared()).synthetic_result?.ok).toBe(false);
      expect(await saved(run)).toEqual([]);
      expect(await denials(f.tenant.id)).toEqual(["prepared_request_changed"]);
    } finally {
      remote.setHandler((_, response) => jsonResponse(response, 200, { sent: true }));
    }
  });
}

test("a SQL connector that changed after the confirmation is refused", async () => {
  const f = await sqlFixture("connector");
  await f.runTool("synthetic");
  await tdb.db
    .update(connectors)
    .set({ dsn: `${tdb.url}?application_name=other` })
    .where(and(eq(connectors.tenant_id, f.tenant.id), eq(connectors.id, f.store.id)));
  expect((await f.confirmPrepared()).synthetic_result?.ok).toBe(false);
  expect(await saved("connector")).toEqual([]);
  expect(await denials(f.tenant.id)).toEqual(["prepared_request_changed"]);
});

test("an allowed SQL statement cannot be sent again or exchanged for another", async () => {
  const f = await sqlFixture("repeat");
  await f.runTool("synthetic");
  await f.confirmPrepared();
  const run = (await f.rows()).find((row) => row.tool_approval_id);
  const stepId = Object.keys(run?.tool_approval_dispatches ?? {})[0];
  if (!run || !stepId) throw new Error("missing approved dispatch");
  await tdb.db
    .update(executions)
    .set({ status: "running" })
    .where(and(eq(executions.tenant_id, f.tenant.id), eq(executions.id, run.id)));
  await tdb.db
    .update(executionSteps)
    .set({ status: "running" })
    .where(and(eq(executionSteps.tenant_id, f.tenant.id), eq(executionSteps.id, stepId)));
  const credential = {
    credential_id: null,
    credential_revision: null,
    connection_authority: null,
  };
  const view = await getConnectorForEnvironment(f.tenant.id, f.store.id, "dev", tdb.db);
  const send = async (params: string[]) => {
    const effect: PreparedOperation = {
      driver: "postgres",
      method: "INSERT",
      target: `postgresql://${new URL(tdb.url).host}/`,
      content: { query: INSERT, params, transaction: false },
      opaque: false,
      max_attempts: 1,
    };
    return assertToolApprovalDispatch(
      tdb.db,
      f.tenant.id,
      run.id,
      {
        ...credential,
        step_id: "save",
        step_row_id: stepId,
        connector_id: f.store.id,
        requires_review: true,
        request_max_attempts: 5,
        principal_id: actorId,
        configuration_digest: authorityConnectorDigest(view),
        referenced_authorities: await capturePreparedWorkflowReferences(
          tdb.db,
          f.tenant.id,
          "dev",
          WorkflowDefSchema.parse(f.definition),
        ),
      },
      { effect, credential },
    );
  };
  await expect(send(["repeat", "reviewed"])).rejects.toMatchObject({
    code: "prepared_effect_exhausted",
  });
  await expect(send(["repeat", "other"])).rejects.toMatchObject({
    code: "prepared_request_changed",
  });
  expect(await saved("repeat")).toEqual(["reviewed"]);
});

for (const rotated of [false, true]) {
  test(`an allowed GraphQL mutation ${rotated ? "is refused after its credential changed" : "is sent once"}`, async () => {
    const query = 'mutation Save { save(note: "reviewed") { id } }';
    const sent: unknown[] = [];
    remote.setHandler((request, response) => {
      sent.push(request.headers.authorization);
      jsonResponse(response, 200, { data: { save: { id: "1" } } });
    });
    let rotate = async () => {};
    try {
      const f = await fixture({
        steps: async (tenantId) => {
          const api = await connector({
            tenant_id: tenantId,
            slug: "graph",
            driver: "graphql",
            environment: "dev",
            auth_type: "bearer",
            base_url: `${remote.baseUrl}/graphql`,
            config: { endpoint: `${remote.baseUrl}/graphql` },
          });
          const store = async (token: string) => {
            await upsertCredential(
              {
                tenant_id: tenantId,
                connector_id: api.id,
                environment: "dev",
                mode: "bearer",
                value: { mode: "bearer", token },
                actor_id: null,
              },
              tdb.db,
            );
          };
          await store("first-token");
          rotate = () => store("second-token");
          return [
            {
              id: "save",
              kind: "request",
              protocol: "graphql",
              connector_id: api.id,
              graphql: { query },
            },
          ];
        },
      });
      await f.runTool("synthetic");
      expect(sent).toEqual([]);
      expect(
        JSON.parse((await reviews(f.tenant.id))[0]?.redacted_request_json ?? "{}"),
      ).toMatchObject({ query });
      if (rotated) await rotate();
      expect((await f.confirmPrepared()).synthetic_result?.ok).toBe(!rotated);
      expect(sent).toEqual(rotated ? [] : ["Bearer first-token"]);
    } finally {
      remote.setHandler((_, response) => jsonResponse(response, 200, { sent: true }));
    }
  });
}

test("an allowed file write to object storage is sent once", async () => {
  const sent: string[] = [];
  remote.setHandler((request, response) => {
    sent.push(`${request.method} ${request.url?.split("?")[0]}`);
    jsonResponse(response, 200, {});
  });
  try {
    const f = await fixture({
      steps: async (tenantId) => {
        const store = await connector({
          tenant_id: tenantId,
          slug: "files",
          driver: "s3",
          environment: "dev",
          auth_type: "none",
          config: {
            endpoint: remote.baseUrl,
            region: "us-east-1",
            bucket: "test-bucket",
            force_path_style: true,
          },
        });
        return [
          {
            id: "save",
            kind: "request",
            protocol: "s3",
            method: "PUT",
            connector_id: store.id,
            s3: { key: "report.txt" },
            body: "reviewed report",
          },
        ];
      },
    });
    await f.runTool("synthetic");
    expect(sent).toEqual([]);
    expect(
      JSON.parse((await reviews(f.tenant.id))[0]?.redacted_request_json ?? "{}"),
    ).toMatchObject({ key: "/report.txt", body: { text: "reviewed report", size_bytes: 15 } });
    expect((await f.confirmPrepared()).synthetic_result?.ok).toBe(true);
    expect(sent).toEqual(["PUT /test-bucket/report.txt"]);
  } finally {
    remote.setHandler((_, response) => jsonResponse(response, 200, { sent: true }));
  }
});

for (const changed of [false, true]) {
  test(`an allowed SFTP upload ${changed ? "is refused after its content changed" : "stores the shown content once"}`, async () => {
    const server = await startTestSftpServer(["transfer", "synthetic-password"]);
    let note = "reviewed";
    remote.setHandler((_, response) => jsonResponse(response, 200, { note }));
    try {
      const f = await fixture({
        steps: async (tenantId) => {
          const files = await connector({
            tenant_id: tenantId,
            slug: "files",
            driver: "sftp",
            environment: "dev",
            auth_type: "basic",
            base_url: `sftp://127.0.0.1:${server.port}/data`,
            config: { host_key_sha256: server.host_key_sha256 },
          });
          await upsertCredential(
            {
              tenant_id: tenantId,
              connector_id: files.id,
              environment: "dev",
              mode: "basic",
              value: { mode: "basic", username: "transfer", password: "synthetic-password" },
              actor_id: null,
            },
            tdb.db,
          );
          return [
            { id: "lookup", kind: "request", method: "GET", url: `${remote.baseUrl}/note` },
            {
              id: "save",
              kind: "request",
              protocol: "sftp",
              method: "PUT",
              connector_id: files.id,
              sftp: { path: "report.txt" },
              body: "${scope.lookup.data.note}",
              depends_on: ["lookup"],
            },
          ];
        },
      });
      await f.runTool("synthetic");
      expect(server.files.size).toBe(0);
      const [review] = await reviews(f.tenant.id);
      expect(JSON.parse(review?.redacted_request_json ?? "{}")).toMatchObject({
        path: "report.txt",
        body: { text: "reviewed", size_bytes: 8 },
      });
      expect(JSON.stringify(review)).not.toContain("synthetic-password");
      if (changed) note = "changed";
      expect((await f.confirmPrepared()).synthetic_result?.ok).toBe(!changed);
      expect(server.files.get("/data/report.txt")?.toString()).toBe(
        changed ? undefined : "reviewed",
      );
      if (changed) expect(await denials(f.tenant.id)).toEqual(["prepared_request_changed"]);
    } finally {
      remote.setHandler((_, response) => jsonResponse(response, 200, { sent: true }));
      await server.close();
    }
  });
}
