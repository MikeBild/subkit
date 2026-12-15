import { expect, test } from "bun:test";

const { exercise, ids } = await import(
  new URL("../cli/catalog-audit/exercise.mjs", import.meta.url).href
);
const validRejection = {
  code: "bad_request",
  message: "request validation failed",
  details: {
    formErrors: [],
    fieldErrors: { aliases: ["Too big: expected string to have <=80 characters"] },
  },
};

for (const channel of ["http", "export", "control"])
  for (const [field, value] of [
    ["action", "task.created"],
    ["resource_type", "workflow"],
    ["resource_id", channel === "control" ? "target" : "control"],
  ])
    test(`AC-1: rejects ${channel} ${field} substitution after page boundary`, async () => {
      const events = Array.from({ length: 501 }, (_, i) => ({
        id: String(i),
        resource_name: "Inventory 東京 " + (i + 1),
        action: "task.updated",
        resource_type: "task",
        resource_id: "target",
      }));
      const control = {
        id: "excluded",
        action: "task.updated",
        resource_type: "task",
        resource_id: "control",
      };
      const http = structuredClone(events),
        exported = structuredClone(events);
      const bad = channel === "control" ? control : (channel === "http" ? http : exported)[500]!;
      Object.assign(bad, { [field!]: value });
      let creates = 0;
      const result = await exercise(ids[0], {
        request: async (path: string, method: string) => {
          if (method === "POST")
            return {
              status: 201,
              data: { id: ++creates === 1 ? "target" : "control", revision: 1 },
            };
          if (method === "PUT")
            return { status: 200, data: { id: path.split("/").at(-1), revision: 2 } };
          const params = new URL(path, "http://fixture").searchParams;
          if (params.get("resource_id") === "control")
            return { status: 200, data: { items: [control], next_cursor: null } };
          return {
            status: 200,
            data: {
              items: params.has("cursor") ? http.slice(500) : http.slice(0, 500),
              next_cursor: params.has("cursor") ? null : "page-two",
            },
          };
        },
        cli: async () => ({ exit: 0 }),
        readExport: () => exported.map((row) => JSON.stringify(row)).join("\n") + "\n",
      });
      expect(result.status).toBe("failed");
      expect(result.actual.channel).toBe(channel);
      expect(result.actual.firstDivergence).toBe(channel === "control" ? 0 : 500);
      expect(result.actual.field).toBe(field);
      expect(result.actual.event[field!]).toBe(value);
    });

for (const [label, rejection, expected] of [
  ["length", validRejection, "passed"],
  ["read-only", { code: "bad_request", message: "category is temporarily read-only" }, "failed"],
  [
    "other-field",
    {
      ...validRejection,
      details: { fieldErrors: { purpose: ["Too big: expected string to have <=80 characters"] } },
    },
    "failed",
  ],
  [
    "other-limit",
    {
      ...validRejection,
      details: { fieldErrors: { aliases: ["Too big: expected string to have <=32 characters"] } },
    },
    "failed",
  ],
  ["missing", undefined, "failed"],
] as const)
  test(`AC-4: requires alias length rejection evidence: ${label}`, async () => {
    let aliases: string[] = [];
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
    const result = await exercise(ids[3], {
      request: async (path: string, method: string, body: { aliases: string[] }) => {
        if (path.endsWith("/rename")) {
          if ([...body.aliases[0]!].length === 81) return { status: 400, data: rejection };
          aliases = body.aliases;
          return { status: 200 };
        }
        if (method === "POST") return { status: 201, data: { id: "item" } };
        if (path.endsWith("/item"))
          return { status: 200, data: { id: "item", category: "qa-unicode-boundary" } };
        return {
          status: 200,
          data: {
            categories: [
              {
                category: "qa-unicode-boundary",
                revision: 1,
                aliases,
                total: 1,
                counts: inventory,
              },
            ],
          },
        };
      },
      cli: async () => ({
        exit: 0,
        stdout: JSON.stringify([{ category: "qa-unicode-boundary", ...inventory }]),
      }),
    });
    expect(result.status).toBe(expected);
    expect(result.actual.rejection).toEqual(rejection);
  });
