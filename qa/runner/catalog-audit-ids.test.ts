import { expect, test } from "bun:test";

const { exercise, ids } = await import(
  new URL("../cli/catalog-audit/exercise.mjs", import.meta.url).href
);

for (const channel of ["valid", "http", "export", "both", "control"])
  for (const value of channel === "valid" ? ["valid"] : [undefined, null, "", "  ", 42, false, {}])
    test(`AC-1: ${channel} audit IDs at page two: ${JSON.stringify(value)}`, async () => {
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
      if (channel !== "valid") {
        const changed =
          channel === "control"
            ? [control]
            : channel === "both"
              ? [http[500]!, exported[500]!]
              : [(channel === "http" ? http : exported)[500]!];
        for (const row of changed) {
          if (value === undefined) Reflect.deleteProperty(row, "id");
          else Object.assign(row, { id: value });
        }
      }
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
      expect(result.status).toBe(channel === "valid" ? "passed" : "failed");
      if (channel === "valid") {
        expect(result.actual.firstDivergence).toBeNull();
        expect(result.actual.ids).toHaveLength(501);
        expect(result.actual.unicodeVerified).toBe(true);
      } else {
        expect(result.actual.channel).toBe(channel === "both" ? "http" : channel);
        expect(result.actual.firstDivergence).toBe(channel === "control" ? 0 : 500);
        expect(result.actual.field).toBe("id");
        expect(result.actual.event.id).toEqual(value);
      }
    });
