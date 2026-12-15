import { expect, test } from "bun:test";

const { exercise, ids } = await import(
  new URL("../cli/catalog-audit/exercise.mjs", import.meta.url).href
);

for (const channel of ["http", "export", "both", "control"])
  for (const position of channel === "control" ? [0] : [1, 500])
    for (const defect of channel === "control"
      ? ["null", "array", "string"]
      : ["duplicate", "null", "array", "string"])
      test(`AC-1: ${channel} ${defect} retains position ${position} in receipt`, async () => {
        const events = Array.from({ length: 501 }, (_, i) => ({
          id: String(i),
          resource_name: "Inventory 東京 " + (i + 1),
          action: "task.updated",
          resource_type: "task",
          resource_id: "target",
        }));
        let control: unknown = {
          id: "excluded",
          action: "task.updated",
          resource_type: "task",
          resource_id: "control",
        };
        const http: unknown[] = structuredClone(events);
        const exported: unknown[] = structuredClone(events);
        if (channel === "control")
          control = defect === "null" ? null : defect === "array" ? [] : "invalid";
        for (const rows of channel === "control"
          ? []
          : channel === "both"
            ? [http, exported]
            : [channel === "http" ? http : exported]) {
          rows[position] =
            defect === "duplicate"
              ? { ...events[position], id: String(position - 1) }
              : defect === "null"
                ? null
                : defect === "array"
                  ? []
                  : "invalid";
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
        const receipt = JSON.parse(JSON.stringify(result));
        expect(receipt.status).toBe("failed");
        expect(receipt.actual.firstDivergence).toBe(position);
        expect(receipt.actual.channel).toBe(channel === "both" ? "http" : channel);
        expect(receipt.actual.field).toBe(defect === "duplicate" ? "id" : "event");
      });

for (const scenario of [
  "clean",
  "shared-duplicate-then-null",
  "export-null-before-http-null",
  "http-null-before-export-null",
  "export-filter-before-http-null",
  "reorder-before-null",
])
  test(`AC-1: earliest mixed-defect receipt: ${scenario}`, async () => {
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
    const http: unknown[] = structuredClone(events);
    const exported: unknown[] = structuredClone(events);
    if (scenario === "shared-duplicate-then-null") {
      http[499] = { ...events[499], id: "498" };
      exported[499] = { ...events[499], id: "498" };
      exported[500] = null;
    } else if (scenario === "export-null-before-http-null") {
      exported[499] = null;
      http[500] = null;
    } else if (scenario === "http-null-before-export-null") {
      http[499] = null;
      exported[500] = null;
    } else if (scenario === "export-filter-before-http-null") {
      exported[499] = { ...events[499], action: "task.created" };
      http[500] = null;
    } else if (scenario === "reorder-before-null") {
      [exported[498], exported[499]] = [exported[499], exported[498]];
      http[500] = null;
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
    const receipt = JSON.parse(JSON.stringify(result));
    expect(receipt.status).toBe(scenario === "clean" ? "passed" : "failed");
    if (scenario === "clean") {
      expect(receipt.actual.firstDivergence).toBeNull();
      expect(receipt.actual.unicodeVerified).toBe(true);
    } else {
      expect(receipt.actual.firstDivergence).toBe(scenario === "reorder-before-null" ? 498 : 499);
      expect(receipt.actual.channel).toBe(
        ["shared-duplicate-then-null", "http-null-before-export-null"].includes(scenario)
          ? "http"
          : "export",
      );
      expect(receipt.actual.field).toBe(
        scenario === "export-filter-before-http-null"
          ? "action"
          : ["shared-duplicate-then-null", "reorder-before-null"].includes(scenario)
            ? "id"
            : "event",
      );
    }
  });
