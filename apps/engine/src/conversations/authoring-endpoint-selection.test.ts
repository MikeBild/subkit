import { describe, expect, test } from "bun:test";
import type { DiscoveredEndpoint } from "../connectors/discovery/types.ts";
import {
  formatDiscoveredEndpoints,
  selectDiscoveredEndpoints,
} from "./authoring-endpoint-selection.ts";

function endpoint(path: string, summary: string | null = null): DiscoveredEndpoint {
  return {
    method: "GET",
    path,
    summary,
    description: null,
    operation_id: null,
    scopes: [],
    params: [],
    request_body_schema: null,
    request_content_type: null,
    response_schemas: {},
    pagination_hint: null,
    deprecated: false,
  };
}

describe("authoring endpoint selection", () => {
  test("prioritizes relevant operations beyond the initial catalog window", () => {
    const endpoints = Array.from({ length: 50 }, (_, index) => endpoint(`/unrelated/${index}`));
    endpoints.push(endpoint("/repos/{owner}/{repo}/pulls", "List pull requests"));
    endpoints.push(endpoint("/repos/{owner}/{repo}/actions/runs", "List workflow runs"));

    const selected = selectDiscoveredEndpoints(
      endpoints,
      "Report pull requests and GitHub Actions runs",
      40,
    );

    expect(selected).toHaveLength(40);
    expect(selected.map((entry) => entry.path)).toContain("/repos/{owner}/{repo}/pulls");
    expect(selected.map((entry) => entry.path)).toContain("/repos/{owner}/{repo}/actions/runs");
    expect(endpoints[0]?.path).toBe("/unrelated/0");
  });

  test("preserves source order when the goal has no matching terms", () => {
    const endpoints = [endpoint("/first"), endpoint("/second"), endpoint("/third")];
    expect(
      selectDiscoveredEndpoints(endpoints, "unmatched request", 2).map((entry) => entry.path),
    ).toEqual(["/first", "/second"]);
  });

  test("renders bounded nested fields from a usable 2xx response schema", () => {
    const long = (suffix: string) => `field_${suffix.repeat(72)}`;
    const usable = endpoint("/forecast", "Read forecast");
    usable.response_schemas = {
      "204": { type: "null" },
      "200": {
        type: "object",
        properties: {
          daily: {
            type: "object",
            properties: {
              time: { type: "array", items: { type: "string" } },
              temperature: { type: "array", items: { type: "number" } },
            },
          },
          resources: {
            type: "array",
            items: {
              type: "object",
              properties: {
                urn: { type: "string" },
                links: { type: "object", properties: { self: { type: "string" } } },
              },
            },
          },
          [long("a")]: { type: "string" },
          [long("b")]: { type: "string" },
          [long("c")]: { type: "string" },
        },
      },
    };
    const rendered = formatDiscoveredEndpoints(
      [{ id: "weather", slug: "weather", base_url: "https://weather.example.test" }],
      new Map([
        [
          "weather",
          {
            source_url: "https://weather.example.test/openapi.json",
            fetched_at: "2026-01-01T00:00:00.000Z",
            strategy: "openapi-direct",
            spec_version: "openapi-3",
            title: null,
            servers: [],
            auth_schemes: [],
            endpoints: [usable],
            warnings: [],
          },
        ],
      ]),
      "weather forecast",
    );
    const fieldsText = rendered?.match(/response fields: (.*)$/m)?.[1] ?? "";
    const fields = fieldsText ? fieldsText.split(", ") : [];
    const allowed = new Set([
      "daily",
      "daily.time",
      "daily.temperature",
      "resources",
      "resources[].urn",
      "resources[].links",
      "resources[].links.self",
      long("a"),
      long("b"),
      long("c"),
      "…",
    ]);
    expect(rendered).toContain("daily.time");
    expect(rendered).toContain("daily.temperature");
    expect(rendered).toContain("resources[].urn");
    expect(rendered).toContain("resources[].links.self");
    expect(fields.length).toBeLessThanOrEqual(12);
    expect(fields.every((field) => allowed.has(field))).toBe(true);
    expect(fieldsText.length).toBeLessThanOrEqual(240);
  });

  test("bounds response fields across all selected routes for one connector", () => {
    const broad = (index: number) => {
      const candidate = endpoint(`/resource/${index}`, `Read resource ${index}`);
      candidate.response_schemas = {
        "200": {
          type: "object",
          properties: Object.fromEntries(
            Array.from({ length: 8 }, (_, property) => [
              `field_${index}_${String(property).repeat(70)}`,
              { type: "string" },
            ]),
          ),
        },
      };
      return candidate;
    };
    const endpoints = Array.from({ length: 8 }, (_, index) => broad(index));
    const rendered = formatDiscoveredEndpoints(
      [{ id: "broad", slug: "broad", base_url: "https://api.example.test" }],
      new Map([
        [
          "broad",
          {
            source_url: "https://api.example.test/openapi.json",
            fetched_at: "2026-01-01T00:00:00.000Z",
            strategy: "openapi-direct",
            spec_version: "openapi-3",
            title: null,
            servers: [],
            auth_schemes: [],
            endpoints,
            warnings: [],
          },
        ],
      ]),
      "read resources",
    );
    const summaries = [...(rendered?.matchAll(/response fields: (.*)$/gm) ?? [])].map(
      (match) => match[1] ?? "",
    );
    expect(rendered).toContain("/resource/7");
    expect(summaries.length).toBeLessThan(endpoints.length);
    expect(summaries.reduce((total, fields) => total + fields.length + 20, 0)).toBeLessThanOrEqual(
      1_500,
    );
  });
});
