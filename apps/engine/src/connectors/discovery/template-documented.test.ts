import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { withSelfHostedDriverFetchForTests } from "../../test-helpers/driver-fetch.ts";
import { matchTemplateByUrl } from "../template-url-match.ts";
import { ConnectorTemplateSchema, getBuiltinTemplate, loadBuiltinTemplates } from "../templates.ts";
import { discoverConnectorEndpoints } from "./index.ts";
import { DiscoveryError } from "./types.ts";

const FORECAST_BODY = { latitude: 52.52, longitude: 13.41, daily: { time: ["2026-12-08"] } };

let fixture: ReturnType<typeof Bun.serve>;
let hits: string[] = [];
let forecastStatus = 200;

beforeAll(() => {
  fixture = Bun.serve({
    hostname: "127.0.0.1",
    port: 0,
    fetch(req) {
      const url = new URL(req.url);
      hits.push(`${url.pathname}${url.search}`);
      if (url.pathname === "/v1/forecast") {
        return forecastStatus === 200
          ? Response.json(FORECAST_BODY)
          : Response.json({ error: true, reason: "denied" }, { status: forecastStatus });
      }
      return Response.json({ error: true, reason: "Not found" }, { status: 400 });
    },
  });
});

afterAll(() => fixture.stop(true));

const toFixture = ((input: RequestInfo | URL, init?: RequestInit) => {
  const source = new URL(input instanceof Request ? input.url : String(input));
  const target = new URL(`${source.pathname}${source.search}`, `http://127.0.0.1:${fixture.port}`);
  return fetch(target, init);
}) as typeof fetch;

function run<T>(body: () => Promise<T>): Promise<T> {
  hits = [];
  forecastStatus = 200;
  let out!: T;
  return withSelfHostedDriverFetchForTests(toFixture, async () => {
    out = await body();
  }).then(() => out);
}

describe("open-meteo templates", () => {
  test("both templates validate with auth none and documented endpoints", () => {
    for (const slug of ["open-meteo", "open-meteo-geocoding"]) {
      const template = getBuiltinTemplate(slug);
      expect(template).not.toBeNull();
      expect(ConnectorTemplateSchema.safeParse(template).success).toBe(true);
      expect(template?.driver).toBe("http");
      expect(template?.auth_type).toBe("none");
      expect(template?.credential_hints).toEqual([]);
      expect(template?.documented_endpoints.length).toBeGreaterThan(0);
    }
  });

  test("the forecast template documents /v1/forecast with its query parameters", () => {
    const endpoint = getBuiltinTemplate("open-meteo")?.documented_endpoints[0];
    expect(endpoint?.method).toBe("GET");
    expect(endpoint?.path).toBe("/v1/forecast");
    const names = endpoint?.params.map((p) => p.name) ?? [];
    for (const name of ["latitude", "longitude", "daily", "hourly", "timezone"]) {
      expect(names).toContain(name);
    }
    expect(getBuiltinTemplate("open-meteo-geocoding")?.documented_endpoints[0]?.path).toBe(
      "/v1/search",
    );
  });

  test("each template ships a template skill", async () => {
    const skills = (await import("../template-skills.json")).default as Record<string, unknown>;
    for (const slug of ["open-meteo", "open-meteo-geocoding"]) {
      const template = getBuiltinTemplate(slug);
      expect(template?.default_skill).toBe(`${slug}-basics`);
      expect(skills[`${slug}-basics`]).toBeDefined();
    }
  });

  test("urls resolve to the right template and keep other templates unaffected", () => {
    expect(matchTemplateByUrl("https://api.open-meteo.com")?.template.slug).toBe("open-meteo");
    expect(matchTemplateByUrl("https://api.open-meteo.com/v1/forecast")?.template.slug).toBe(
      "open-meteo",
    );
    expect(
      matchTemplateByUrl("https://geocoding-api.open-meteo.com/v1/search")?.template.slug,
    ).toBe("open-meteo-geocoding");
    const documented = loadBuiltinTemplates()
      .filter((t) => t.documented_endpoints.length > 0)
      .map((t) => t.slug);
    expect(documented.sort()).toEqual([
      "anthropic",
      "open-meteo",
      "open-meteo-geocoding",
      "openai",
    ]);
  });
});

describe("discovery for a template with documented endpoints", () => {
  test("a 400 on the bare base url does not fail discovery", async () => {
    const result = await run(() =>
      discoverConnectorEndpoints({ base_url: "https://api.open-meteo.com" }),
    );
    expect(result.strategy).toBe("template-documented");
    expect(result.endpoints.map((e) => e.path)).toEqual(["/v1/forecast"]);
    expect(result.endpoints[0]?.params.map((p) => p.name)).toContain("latitude");
    expect(result.warnings).toEqual([]);
    expect(hits).toHaveLength(1);
    expect(hits[0]).toStartWith("/v1/forecast?");
    expect(hits).not.toContain("/");
  });

  test("a template id resolves the same documented endpoints", async () => {
    const result = await run(() =>
      discoverConnectorEndpoints({ template_id: "open-meteo-geocoding" }),
    );
    expect(result.strategy).toBe("template-documented");
    expect(result.endpoints.map((e) => e.path)).toEqual(["/v1/search"]);
  });

  test("an unreachable documented endpoint still returns the documented list with a warning", async () => {
    const result = await run(async () => {
      forecastStatus = 429;
      return discoverConnectorEndpoints({ base_url: "https://api.open-meteo.com/v1/forecast" });
    });
    expect(result.strategy).toBe("template-documented");
    expect(result.warnings.map((w) => w.code)).toEqual([
      "template_documented:probe_unexpected_status",
    ]);
  });

  test("an auth failure on the documented endpoint is reported as auth_required", async () => {
    const failure = await run(async () => {
      forecastStatus = 401;
      return discoverConnectorEndpoints({ base_url: "https://api.open-meteo.com" }).catch(
        (err: unknown) => err,
      );
    });
    expect(failure).toBeInstanceOf(DiscoveryError);
    expect((failure as DiscoveryError).code).toBe("auth_required");
  });

  test("a url without a documented template keeps the regular strategy chain", async () => {
    const failure = await run(() =>
      discoverConnectorEndpoints({ base_url: "https://api.unknown-vendor.example" }).catch(
        (err: unknown) => err,
      ),
    );
    expect(failure).toBeInstanceOf(DiscoveryError);
    expect(hits).not.toContain("/v1/forecast");
  });
});
