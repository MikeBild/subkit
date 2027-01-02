import { expect, test } from "bun:test";
import { resolveUrl } from "../../connectors/drivers/resolve-url.ts";
import { assertReadPath, readPathBoundary, readPathTarget } from "../read-path-boundary.ts";
import { WorkflowDefSchema } from "../types.ts";

const request = (overrides: Record<string, unknown> = {}) => {
  const step = WorkflowDefSchema.parse({
    name: "Resource report",
    steps: [
      {
        id: "read",
        connector_id: "00000000-0000-4000-8000-000000000001",
        kind: "request",
        method: "GET",
        path: "/v2/projects/${item.id}/resources",
        ...overrides,
      },
    ],
  }).steps[0];
  if (step?.kind !== "request") throw new Error("missing request");
  return step;
};
const base = "https://api.example.test";
test("review bounds a variable resource identifier to one read-only collection", () => {
  const boundary = readPathBoundary(request(), base);
  expect(boundary).toEqual({
    origin: base,
    segments: ["", "v2", "projects", null, "resources"],
    search: "",
  });
  if (!boundary) throw new Error("missing boundary");
  expect(readPathTarget(boundary)).toBe(`${base}/v2/projects/{ID}/resources`);
  expect(() =>
    assertReadPath(boundary, {
      method: "GET",
      url: `${base}/v2/projects/project-123/resources`,
      headers: {},
      body: null,
    }),
  ).not.toThrow();
  for (const url of [
    "https://evil.test/v2/projects/project-123/resources",
    `${base}/v2/projects/project-123/credentials`,
    `${base}/v2/projects/project-123/resources?include=secrets`,
    `${base}/v2/projects/project%2F123/resources`,
    `${base}/v2/projects/project%252F123/resources`,
    `${base}/v2/projects//resources`,
    `${base}/v2/projects/project-123/resources#fragment`,
    "https://user@api.example.test/v2/projects/project-123/resources",
  ])
    expect(() =>
      assertReadPath(boundary, { method: "GET", url, headers: {}, body: null }),
    ).toThrow();
  expect(() =>
    assertReadPath(boundary, {
      method: "POST",
      url: `${base}/v2/projects/project-123/resources`,
      headers: {},
      body: null,
    }),
  ).toThrow();
  expect(() => assertReadPath(boundary, undefined)).toThrow();
});
test("variable writes, hosts, partial segments and unrelated dynamic fields stay unsupported", () => {
  const runtime = "${item.id}";
  for (const overrides of [
    { method: "POST" },
    { body: { data: runtime } },
    { headers: { Authorization: runtime } },
    { path: `https://${runtime}/resources` },
    { path: `/${runtime}/resources` },
    { path: `/v2/projects/prefix-${runtime}/resources` },
    { query: { id: runtime } },
    { path: `/v2/projects/${runtime}/resources?key=${runtime}` },
    { path: `/v2/projects/${runtime}/resources`, url: "https://other.test" },
  ])
    expect(readPathBoundary(request(overrides), base)).toBeNull();
});

for (const connector of [`${base}/v1`, `${base}/v1/`, `${base}/rest/v1`])
  test(`bug #1878: the review covers the address that ${connector} really calls`, () => {
    for (const path of ["/pages/${item.id}", "pages/${item.id}"]) {
      const boundary = readPathBoundary(request({ path }), connector);
      if (!boundary) throw new Error("missing boundary");
      const call = (authored: string) => ({
        method: "GET",
        url: resolveUrl(connector, authored).href,
        headers: {},
        body: null,
      });
      expect(readPathTarget(boundary)).toBe(`${connector.replace(/\/$/, "")}/pages/{ID}`);
      expect(() => assertReadPath(boundary, call("/pages/page-1"))).not.toThrow();
      expect(() => assertReadPath(boundary, call("/users/page-1"))).toThrow();
      expect(() =>
        assertReadPath(boundary, { ...call(""), url: `${base}/pages/page-1` }),
      ).toThrow();
      expect(() =>
        assertReadPath(boundary, { ...call(""), url: `${base}/v2/pages/page-1` }),
      ).toThrow();
      expect(
        readPathBoundary(request({ path }), `${boundary.origin}${boundary.base_path ?? ""}`),
      ).toEqual(boundary);
    }
  });
test("bug #1878: a path that repeats the base path is reviewed once", () => {
  const boundary = readPathBoundary(request({ path: "/v1/pages/${item.id}" }), `${base}/v1`);
  expect(boundary).toEqual({ origin: base, segments: ["", "v1", "pages", null], search: "" });
});
for (const prefix of ["/v0", "/v0/", "/rest/v1", "/rest/v1/"])
  test(`a base path ${prefix} does not make a variable first segment reviewable`, () => {
    for (const path of ["${item.id}", "/${item.id}/resources", "${item.base}/${item.table}"])
      expect(readPathBoundary(request({ path }), `${base}${prefix}`)).toBeNull();
  });
test("an address of its own keeps its path without the connector's base path", () => {
  const step = request({ path: undefined, url: `${base}/v2/projects/\${item.id}` });
  expect(readPathBoundary(step, `${base}/v1`)).toEqual({
    origin: base,
    segments: ["", "v2", "projects", null],
    search: "",
  });
});
