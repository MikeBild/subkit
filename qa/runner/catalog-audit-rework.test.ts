import { expect, test } from "bun:test";

const { exercise, ids } = await import(
  new URL("../cli/catalog-audit/exercise.mjs", import.meta.url).href
);
const { counts } = await import(new URL("../cli/catalog-audit/verdicts.mjs", import.meta.url).href);
const good = {
  total: 3,
  workflow: 1,
  file: 1,
  intake: 1,
  connector: 0,
  knowledge_source: 0,
  skill: 0,
  task: 0,
};
for (const kind of ["connector", "knowledge_source", "skill", "task"])
  for (const channel of [0, 1])
    test(`AC-3: rejects extra ${kind} in channel ${channel}`, () => {
      const rows = [good, good];
      rows[channel] = { ...good, [kind]: 1 };
      expect(counts(...rows).status).toBe("failed");
    });

async function outcome(id: string, ports: object) {
  try {
    return (await exercise(id, ports)).status;
  } catch {
    return "failed";
  }
}
for (const defect of ["none", "unicode", "pages", "control", "shared-corruption", "duplicate-name"])
  test(`AC-1: independent export readback checks ${defect}`, async () => {
    const events = Array.from({ length: 501 }, (_, i) => ({
      id: String(i),
      resource_name: "Inventory 東京 " + (i + 1),
      action: "task.updated",
      resource_type: "task",
      resource_id: "target",
    }));
    if (defect === "shared-corruption") events[0]!.resource_name = "Inventory ?? 1";
    if (defect === "duplicate-name") events[0]!.resource_name = events[1]!.resource_name;
    let creates = 0;
    let controlRead = false;
    const status = await outcome(ids[0], {
      request: async (path: string, method: string) => {
        if (method === "POST")
          return { status: 201, data: { id: ++creates === 1 ? "target" : "control", revision: 1 } };
        if (method === "PUT")
          return { status: 200, data: { id: path.split("/").at(-1), revision: 2 } };
        const params = new URL(path, "http://fixture").searchParams;
        if (params.get("resource_id") === "control") {
          controlRead = true;
          return {
            status: 200,
            data: {
              items:
                defect === "control"
                  ? []
                  : [
                      {
                        id: "excluded",
                        action: "task.updated",
                        resource_type: "task",
                        resource_id: "control",
                      },
                    ],
              next_cursor: null,
            },
          };
        }
        const boundary = defect === "pages" ? 499 : 500;
        return {
          status: 200,
          data: {
            items: params.has("cursor") ? events.slice(boundary) : events.slice(0, boundary),
            next_cursor: params.has("cursor") ? null : "next",
          },
        };
      },
      cli: async () => ({ exit: 0 }),
      readExport: () =>
        events
          .map((row) =>
            JSON.stringify({
              ...row,
              resource_name: defect === "unicode" ? "??" : row.resource_name,
            }),
          )
          .join("\n") + "\n",
    });
    expect(status).toBe(defect === "none" ? "passed" : "failed");
    if (defect === "none") expect(controlRead).toBe(true);
  });

for (const defect of [false, true])
  test(`AC-2: verifies alias before reset (lost=${defect})`, async () => {
    let edits = 0;
    const status = await outcome(ids[1], {
      request: async (path: string, method: string) => {
        if (path.endsWith("/rename")) {
          edits++;
          return { status: 200 };
        }
        if (method === "POST") return { status: 201, data: { id: "item" } };
        if (path.endsWith("/item"))
          return { status: 200, data: { id: "item", category: "qa-purpose-reset" } };
        return {
          status: 200,
          data: {
            categories: [
              {
                category: "qa-purpose-reset",
                revision: 1,
                total: 1,
                counts: { ...good, total: 1, workflow: 0, file: 0 },
                purpose: edits === 1 ? "Manual inventory · 東京" : null,
                purpose_source: edits === 1 ? "human" : null,
                aliases: defect && edits === 1 ? [] : ["dispatch"],
              },
            ],
          },
        };
      },
      cli: async () => ({
        exit: 0,
        stdout: JSON.stringify([
          { category: "qa-purpose-reset", ...good, total: 1, workflow: 0, file: 0 },
        ]),
      }),
    });
    expect(status).toBe(defect ? "failed" : "passed");
  });

for (const defect of [
  "none",
  "missing",
  "sibling",
  "page-two",
  "sibling-page-two",
  "workflow-page-two",
  "file-page-two",
  "wrong-total",
])
  test(`AC-3: filtered inventory checks ${defect}`, async () => {
    const name = "qa-distinct-kinds";
    let items = 0;
    const contents = new Set<string>();
    const reads: string[] = [];
    const result = await exercise(ids[2], {
      request: async (path: string, method: string, body: { title: string; body: string }) => {
        if (method === "POST" && path === "/v1/intake/items") {
          const content = JSON.stringify([body.title, body.body]);
          expect(contents.has(content)).toBe(false);
          contents.add(content);
        }
        if (method === "POST")
          return {
            status: 201,
            data: {
              id:
                path === "/v1/workflows"
                  ? "workflow"
                  : path.endsWith("/file")
                    ? "upload"
                    : ++items === 1
                      ? "item"
                      : "sibling",
            },
          };
        if (method === "PATCH") return { status: 200, data: {} };
        reads.push(path);
        if (path === "/v1/categories")
          return {
            status: 200,
            data: { categories: [{ category: name, total: 3, counts: good }] },
          };
        if (path.includes("?")) {
          const resource = path.split("?")[0];
          const id =
            resource === "/v1/workflows"
              ? "workflow"
              : resource === "/v1/files"
                ? "file"
                : path.includes("qa-excluded-category")
                  ? "sibling"
                  : "item";
          const paged =
            (resource === "/v1/intake/items" &&
              ((defect === "page-two" && id === "item") ||
                (defect === "sibling-page-two" && id === "sibling"))) ||
            (defect === "workflow-page-two" && resource === "/v1/workflows") ||
            (defect === "file-page-two" && resource === "/v1/files");
          if (paged)
            return {
              status: 200,
              data: {
                items: [
                  { id: path.includes("cursor=") ? (id === "item" ? "sibling" : "item") : id },
                ],
                total: 2,
                next_cursor: path.includes("cursor=") ? null : "page-2",
              },
            };
          return {
            status: 200,
            data: {
              total: defect === "wrong-total" ? 2 : undefined,
              items:
                defect === "missing"
                  ? []
                  : [{ id }, ...(defect === "sibling" ? [{ id: "sibling" }] : [])],
              next_cursor: null,
            },
          };
        }
        return {
          status: 200,
          data: {
            id: path.split("/").at(-1),
            category: path.endsWith("/sibling") ? "qa-excluded-category" : name,
            attachment: { file_id: "file" },
          },
        };
      },
      cli: async () => ({ exit: 0, stdout: JSON.stringify([{ category: name, ...good }]) }),
    });
    expect(result.status).toBe(defect === "none" ? "passed" : "failed");
    expect(result.actual.memberships).toHaveLength(4);
    if (defect.endsWith("page-two")) {
      expect(
        result.actual.memberships.some(
          (row: { pages: unknown[]; ids: string[] }) =>
            row.pages.length === 2 && row.ids.length === 2,
        ),
      ).toBe(true);
    }
    if (defect === "none") {
      expect(reads).toContain("/v1/intake/items/sibling");
      for (const path of ["/v1/workflows", "/v1/files", "/v1/intake/items"])
        expect(reads).toContain(path + "?category=" + name);
    }
  });

test("AC-2: signed CLI readback uses the separate reader identity", async () => {
  const { mkdtemp, writeFile, readFile, rm } = await import("node:fs/promises");
  const { tmpdir } = await import("node:os");
  const { join } = await import("node:path");
  const dir = await mkdtemp(join(tmpdir(), "qa3-reader-"));
  let edits = 0;
  const server = Bun.serve({
    port: 0,
    fetch(request) {
      const path = new URL(request.url).pathname;
      let status = 200;
      let data: object = {};
      if (path === "/v1/bootstrap/complete") data = { api_key: "bootstrap", user_id: "author" };
      else if (path === "/v1/identity/api-keys") {
        status = 201;
        return request
          .json()
          .then((body) =>
            Response.json(
              { plaintext_key: body.owner_id === "author" ? "writer-key" : "reader-key" },
              { status },
            ),
          );
      } else if (path === "/v1/identity/users") {
        status = 201;
        data = { id: "reader", invite: { plaintext_token: "invite" } };
      } else if (path.endsWith("/rename")) edits++;
      else if (path === "/v1/intake/items") {
        status = 201;
        data = { id: "item" };
      } else if (path.endsWith("/item")) data = { id: "item", category: "qa-purpose-reset" };
      else if (path === "/v1/categories")
        data = {
          categories: [
            {
              category: "qa-purpose-reset",
              revision: 1,
              total: 1,
              counts: { ...good, total: 1, workflow: 0, file: 0 },
              purpose: edits === 1 ? "Manual inventory · 東京" : null,
              purpose_source: edits === 1 ? "human" : null,
              aliases: ["dispatch"],
            },
          ],
        };
      return Response.json(data, { status });
    },
  });
  try {
    await writeFile(join(dir, "engine.raw"), "");
    await writeFile(
      join(dir, "cli"),
      '#!/bin/sh\nprintf "%s" "$SUBKIT_API_KEY" > "$HOME-key"\nprintf \'[{"category":"qa-purpose-reset","total":1,"intake":1,"workflow":0,"file":0,"connector":0,"knowledge_source":0,"skill":0,"task":0}]\'\n',
      { mode: 0o755 },
    );
    const child = Bun.spawn(["bun", "qa/cli/catalog-audit/journey.mjs"], {
      env: {
        ...process.env,
        QA_BASE: server.url.href,
        QA_BOOTSTRAP_KEY: "bootstrap",
        QA_ONLY: ids[1],
        QA_RESULTS: dir,
        QA_RUNTIME: dir,
        QA_CLI: join(dir, "cli"),
      },
      stdout: "pipe",
      stderr: "pipe",
    });
    expect(await child.exited).toBe(0);
    expect(JSON.parse(await readFile(join(dir, ids[1] + ".json"), "utf8")).status).toBe("passed");
    expect(await readFile(join(dir, "cli-home-key"), "utf8")).toBe("reader-key");
  } finally {
    server.stop(true);
    await rm(dir, { recursive: true, force: true });
  }
});

for (const journey of [1, 3])
  for (const channel of ["http", "cli"])
    for (const defect of ["none", "substitution", "extra-kind"])
      test(`AC-${journey + 1}: ${channel} single member inventory rejects ${defect}`, async () => {
        const name = journey === 1 ? "qa-purpose-reset" : "qa-unicode-boundary";
        let aliases: string[] = [];
        let purpose: string | null = null;
        const inventory = {
          total: 1,
          intake: 1,
          file: 0,
          workflow: 0,
          connector: 0,
          knowledge_source: 0,
          skill: 0,
          task: 0,
        };
        const bad =
          defect === "substitution"
            ? { ...inventory, intake: 0, file: 1 }
            : defect === "extra-kind"
              ? { ...inventory, task: 1 }
              : inventory;
        const status = await outcome(ids[journey], {
          request: async (
            path: string,
            method: string,
            body: { aliases: string[]; purpose: string | null },
          ) => {
            if (path.endsWith("/rename")) {
              if ([...body.aliases[0]!].length > 80)
                return {
                  status: 400,
                  data: {
                    code: "bad_request",
                    message: "request validation failed",
                    details: {
                      fieldErrors: {
                        aliases: ["Too big: expected string to have <=80 characters"],
                      },
                    },
                  },
                };
              aliases = body.aliases;
              purpose = body.purpose;
              return { status: 200 };
            }
            if (method === "POST") return { status: 201, data: { id: "item" } };
            if (path.endsWith("/item"))
              return { status: 200, data: { id: "item", category: name } };
            return {
              status: 200,
              data: {
                categories: [
                  {
                    category: name,
                    revision: 1,
                    aliases,
                    purpose,
                    purpose_source: purpose ? "human" : null,
                    total: 1,
                    counts: channel === "http" ? bad : inventory,
                  },
                ],
              },
            };
          },
          cli: async () => ({
            exit: 0,
            stdout: JSON.stringify([{ category: name, ...(channel === "cli" ? bad : inventory) }]),
          }),
        });
        expect(status).toBe(defect === "none" ? "passed" : "failed");
      });
