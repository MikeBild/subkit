import { expect, test } from "bun:test";
import { resolveUrl } from "./resolve-url.ts";

for (const base of ["https://reader.example.test", "https://reader.example.test/v1/"]) {
  test(`bug #1341: embedded page URLs stay on the configured reader ${base}`, () => {
    const prefix = base.endsWith("/") ? base : `${base}/`;
    expect(resolveUrl(base, "/https://example.test/café/東京?q=a%2Bb%26c").href).toBe(
      `${prefix}https://example.test/caf%C3%A9/%E6%9D%B1%E4%BA%AC?q=a%2Bb%26c`,
    );
    expect(resolveUrl(base, "/http://example.test/page").href).toBe(
      `${prefix}http://example.test/page`,
    );
  });
}

test("explicit absolute URLs and ordinary base-relative paths retain their behavior", () => {
  expect(resolveUrl("https://reader.example.test/v1", "https://other.example.test/page").href).toBe(
    "https://other.example.test/page",
  );
  expect(resolveUrl("https://reader.example.test/v1", "/v1/users?limit=3").href).toBe(
    "https://reader.example.test/v1/users?limit=3",
  );
  expect(resolveUrl("https://reader.example.test/v1", "/users").href).toBe(
    "https://reader.example.test/v1/users",
  );
  expect(() => resolveUrl(null, "/https://example.test/page")).toThrow("no base_url");
});
