import { describe, expect, test } from "bun:test";
import { endpointKey, versionHeaders } from "./endpoint-key.ts";

describe("endpointKey", () => {
  test("keeps placeholders and drops the query", () => {
    expect(endpointKey({ method: "post", path: "/repos/${input.repo}/dispatches?x=1" })).toBe(
      "POST /repos/${input.repo}/dispatches",
    );
  });

  test("defaults to GET and falls back to the url", () => {
    expect(endpointKey({ url: "https://api.test/v1/a" })).toBe("GET https://api.test/v1/a");
    expect(endpointKey({})).toBe("GET /");
  });

  test("two API versions of one path are two endpoints", () => {
    const at = (version: string) =>
      endpointKey({ path: "/runs", headers: { "X-GitHub-Api-Version": version, Accept: "x" } });
    expect(at("2022-11-28")).toBe("GET /runs · x-github-api-version: 2022-11-28");
    expect(at("2026-03-10")).not.toBe(at("2022-11-28"));
  });

  test("the order of the version headers does not change the key", () => {
    const key = "GET /runs · api-version: 2 · x-schema-version: 7";
    expect(
      endpointKey({ path: "/runs", headers: { "X-Schema-Version": "7", "Api-Version": "2" } }),
    ).toBe(key);
    expect(
      endpointKey({ path: "/runs", headers: { "Api-Version": "2", "X-Schema-Version": "7" } }),
    ).toBe(key);
  });
});

describe("versionHeaders", () => {
  test("picks only string version headers", () => {
    expect(versionHeaders({ "Notion-Version": "1", Authorization: "t", "X-Version": 2 })).toEqual({
      "notion-version": "1",
    });
    expect(versionHeaders(undefined)).toEqual({});
    expect(versionHeaders("X-Version: 1")).toEqual({});
  });
});
