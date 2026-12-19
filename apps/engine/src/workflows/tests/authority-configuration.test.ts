import { expect, test } from "bun:test";
import { authorityConnectorDigest } from "../authority-configuration.ts";

const connector = {
  id: "00000000-0000-4000-8000-000000000001",
  driver: "http" as const,
  environment: "dev" as const,
  auth_type: "none" as const,
  base_url: "https://example.test",
  dsn: null,
  config: {},
  template_slug: null,
  template_source: null,
  template_version: null,
  template_snapshot: null,
};

test("every material connector field participates in the dispatch digest", () => {
  const original = authorityConnectorDigest(connector);
  const alternatives: Array<Parameters<typeof authorityConnectorDigest>[0]> = [
    { ...connector, id: "00000000-0000-4000-8000-000000000002" },
    { ...connector, driver: "graphql" },
    { ...connector, environment: "prod" },
    { ...connector, auth_type: "bearer" },
    { ...connector, base_url: "https://other.example.test" },
    { ...connector, dsn: "postgres://example.test/database" },
    { ...connector, config: { headers: { "X-Account": "different" } } },
    { ...connector, template_slug: "different" },
    { ...connector, template_source: "builtin" },
    { ...connector, template_version: 2 },
    { ...connector, template_snapshot: { purpose: "different" } },
    null,
  ];
  for (const alternative of alternatives)
    expect(authorityConnectorDigest(alternative)).not.toBe(original);
});

test("configuration ordering and operational health never widen or invalidate a boundary", () => {
  const first = { ...connector, config: { first: 1, second: 2 } };
  const second = {
    ...connector,
    config: { second: 2, first: 1 },
    circuit_failure_count: 7,
    enabled: true,
  };
  expect(authorityConnectorDigest(first)).toBe(authorityConnectorDigest(second));
  expect(authorityConnectorDigest(null)).toBe(authorityConnectorDigest(undefined));
});

test("the captured digest cannot mutate along with a subsequently changed connector object", () => {
  const mutable = { ...connector, config: { recipient: "reviewed@example.test" } };
  const captured = authorityConnectorDigest(mutable);
  mutable.config.recipient = "different@example.test";
  expect(authorityConnectorDigest(mutable)).not.toBe(captured);
});

test("connectors approved before the probe baseline existed keep their exact digest", () => {
  const probe_endpoint = { method: "GET", path: "/me" };
  expect(authorityConnectorDigest(connector)).toBe(
    "bef6da424b479f8a2f9e0cb77239a87b54f53418e7f89232d7bbd637a68035fb",
  );
  expect(
    authorityConnectorDigest({ ...connector, config: { timeout_ms: 30000, max_retries: 0 } }),
  ).toBe("51144fc006e4cf740c90dc73eacab05399e507e231a860eb667817c161ca18c8");
  expect(
    authorityConnectorDigest({
      ...connector,
      config: { probe_endpoint: null },
      authority_probe_baseline: { probe_endpoint: null },
    }),
  ).toBe("53bd69caf9e68df9d42b9efbe8596f9b1ce0dbe8d038b4e410bd69ded899a8d1");
  expect(
    authorityConnectorDigest({
      ...connector,
      config: { timeout_ms: 30000, probe_endpoint },
      authority_probe_baseline: { probe_endpoint },
    }),
  ).toBe("2d093ed15b9ec3d3c6e040f0ca5760873881be128e4f6b1a8679c5dd597bab05");
});

test("adding, changing or removing the connection test path leaves the digest alone", () => {
  for (const authority_probe_baseline of [null, { probe_endpoint: { path: "/old" } }]) {
    const before = authorityConnectorDigest({ ...connector, authority_probe_baseline });
    for (const config of [
      { probe_endpoint: { method: "GET", path: "/me" } },
      { probe_endpoint: null },
      { probe_endpoint: { path: "/${input.id}" } },
    ])
      expect(authorityConnectorDigest({ ...connector, config, authority_probe_baseline })).toBe(
        before,
      );
    expect(
      authorityConnectorDigest({
        ...connector,
        config: { timeout_ms: 5 },
        authority_probe_baseline,
      }),
    ).not.toBe(before);
  }
});
