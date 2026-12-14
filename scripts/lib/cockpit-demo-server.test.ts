import { describe, expect, setSystemTime, test } from "bun:test";
import { demoResponse } from "./cockpit-demo-server.ts";

describe("repository eval fixture", () => {
  test("publishes a valid repo contract and makes the workflow derive the top five", async () => {
    expect((await demoResponse(new Request("http://demo-api:8080/"))).status).toBe(404);
    const spec = (await (
      await demoResponse(new Request("http://demo-api:8080/openapi.json"))
    ).json()) as {
      openapi: string;
      paths: Record<string, { get?: { operationId?: string } }>;
    };
    expect(spec.openapi).toMatch(/^3\./);
    const operation = spec.paths["/orgs/eval-org/repos"]?.get;
    expect(operation?.operationId).toBe("listEvalOrgRepositories");
    expect(operation).toBeDefined();

    const response = await demoResponse(
      new Request("http://demo-api:8080/orgs/eval-org/repos?sort=updated&per_page=100"),
    );
    expect(response.status).toBe(200);
    const rows = (await response.json()) as Array<{ name: string; stargazers_count: number }>;
    expect(rows).toHaveLength(6);
    expect(rows.map((row) => row.name)).toEqual([
      "beacon",
      "fable",
      "atlas",
      "delta",
      "compass",
      "ember",
    ]);

    const topFive = [...rows]
      .sort((left, right) => right.stargazers_count - left.stargazers_count)
      .slice(0, 5);
    expect(topFive.map((row) => row.name)).toEqual([
      "atlas",
      "beacon",
      "compass",
      "delta",
      "ember",
    ]);
    expect(topFive.some((row) => row.name === "fable")).toBe(false);
    expect(
      (await demoResponse(new Request("http://demo-api:8080/orgs/eval-org/repos?sort=stars")))
        .status,
    ).toBe(400);
  });

  test("discovers the endpoints used by every workflow eval at the shared base URL", async () => {
    const spec = await (
      await demoResponse(new Request("http://demo-api:8080/openapi.json"))
    ).json();
    const required = {
      "/v1/forecast": "get",
      "/mail-sink": "post",
      "/v2/projects": "get",
      "/v2/projects/{project_id}/resources": "get",
      "/v2/droplets/{id}": "get",
      "/gmail/v1/users/me/profile": "get",
      "/gmail/v1/users/me/messages/send": "post",
      "/gmail/v1/users/me/messages": "get",
      "/gmail/v1/users/me/messages/{id}": "get",
      "/repos/eval-org/nod/commits": "get",
      "/repos/eval-org/nod/commits/{sha}": "get",
    };
    for (const [path, method] of Object.entries(required)) {
      expect(spec.paths[path]?.[method]?.responses["200"]).toBeDefined();
    }
    const forecast = spec.paths["/v1/forecast"].get;
    const schema = forecast.responses["200"].content["application/json"].schema;
    const sample = await (
      await demoResponse(new Request("http://demo-api:8080/v1/forecast"))
    ).json();
    expect(Object.keys(schema.properties.daily.properties).sort()).toEqual(
      Object.keys(sample.daily).sort(),
    );
  });

  test("dates the forecast from today and respects the requested number of days", async () => {
    setSystemTime(new Date("2028-02-28T23:59:00Z"));
    try {
      const url = "http://demo-api:8080/v1/forecast";
      const full = await (await demoResponse(new Request(url))).json();
      expect(full.daily.time).toHaveLength(7);
      for (const invalid of ["0", "8", "1.5", "invalid"]) {
        expect((await demoResponse(new Request(`${url}?forecast_days=${invalid}`))).status).toBe(
          400,
        );
      }
      const short = await (await demoResponse(new Request(`${url}?forecast_days=3`))).json();
      expect(short.daily.time).toEqual(["2028-02-28", "2028-02-29", "2028-03-01"]);
      expect(short.daily.temperature_2m_max).toEqual(full.daily.temperature_2m_max.slice(0, 3));
      expect(short.daily.temperature_2m_min).toEqual(full.daily.temperature_2m_min.slice(0, 3));
    } finally {
      setSystemTime();
    }
  });

  test("keeps the existing users compatibility route", async () => {
    const response = await demoResponse(new Request("http://demo-api:8080/users"));
    expect(response.status).toBe(200);
    const body = (await response.json()) as { users: Array<{ id: string }> };
    expect(body.users.map((user) => user.id)).toEqual([
      "contact-jana",
      "contact-tim",
      "contact-sara",
    ]);
  });
});

describe("local provider eval fixtures", () => {
  test("serves deterministic droplet rows and keeps local delivery held", async () => {
    const spec = await (
      await demoResponse(new Request("http://demo-api:8080/openapi.json"))
    ).json();
    const dropletSchema =
      spec.paths["/v2/droplets/{id}"].get.responses["200"].content["application/json"].schema
        .properties.droplet.properties;
    expect(dropletSchema.memory.description).toContain("megabytes (MB)");
    expect(dropletSchema.disk.description).toContain("gigabytes (GB)");
    const projectRows = await (
      await demoResponse(new Request("http://demo-api:8080/v2/projects"))
    ).json();
    expect(projectRows).toEqual({
      projects: [
        { id: "5d8c9f4a-2f64-4ea5-a274-b40bd2a26b5a", name: "Orbit" },
        { id: "987d54c6-1a70-4ddb-91ad-3a2f00c6c49e", name: "Harbor" },
      ],
    });
    const resources = await (
      await demoResponse(
        new Request(
          "http://demo-api:8080/v2/projects/5d8c9f4a-2f64-4ea5-a274-b40bd2a26b5a/resources",
        ),
      )
    ).json();
    expect(resources).toMatchObject({
      resources: [{ urn: "do:droplet:101", status: "ok" }],
    });
    const droplet = await (
      await demoResponse(new Request("http://demo-api:8080/v2/droplets/101"))
    ).json();
    expect(droplet).toEqual({
      droplet: {
        id: 101,
        name: "Aurora",
        vcpus: 4,
        memory: 8192,
        disk: 160,
      },
    });
    expect(droplet.droplet.memory).toBe(8192);
    expect(droplet.droplet.disk).toBe(160);
    const secondDroplet = await (
      await demoResponse(new Request("http://demo-api:8080/v2/droplets/202"))
    ).json();
    expect(secondDroplet.droplet.memory).toBe(4096);
    expect(secondDroplet.droplet.disk).toBe(80);
    const raw = Buffer.from(
      "To: eval@example.test\r\nSubject: local fixture\r\n\r\nheld",
      "utf8",
    ).toString("base64url");
    const delivery = await demoResponse(
      new Request("http://demo-api:8080/gmail/v1/users/me/messages/send", {
        method: "POST",
        body: JSON.stringify({ raw }),
      }),
    );
    expect(await delivery.json()).toMatchObject({ fixture: true, delivery: "held" });
    const profile = await (
      await demoResponse(new Request("http://demo-api:8080/gmail/v1/users/me/profile"))
    ).json();
    expect(profile).toEqual({
      emailAddress: "mailer@example.test",
      fixture: true,
      source: "local_fixture",
    });
    expect(
      (
        await demoResponse(
          new Request("http://demo-api:8080/gmail/v1/users/me/messages/send", {
            method: "POST",
            body: JSON.stringify({ text: "not a MIME message" }),
          }),
        )
      ).status,
    ).toBe(400);
    expect(
      (
        await demoResponse(
          new Request("http://demo-api:8080/gmail/v1/users/me/messages/send", {
            method: "POST",
            body: JSON.stringify({ raw: "bm90LWEtbWltZS1tZXNzYWdl" }),
          }),
        )
      ).status,
    ).toBe(400);
  });

  test("exposes a local MCP OAuth resource that requires sign-in", async () => {
    const resource = await demoResponse(
      new Request("http://demo-api:8080/mcp/oauth", { method: "POST" }),
    );
    expect(resource.status).toBe(401);
    expect(resource.headers.get("www-authenticate")).toContain("oauth-protected-resource");
    expect(
      await (
        await demoResponse(
          new Request("http://demo-api:8080/.well-known/oauth-protected-resource/mcp/oauth"),
        )
      ).json(),
    ).toMatchObject({
      resource: "http://demo-api:8080/mcp/oauth",
      authorization_servers: ["http://demo-api:8080"],
    });
    expect(
      await (
        await demoResponse(
          new Request("http://demo-api:8080/.well-known/oauth-authorization-server"),
        )
      ).json(),
    ).toMatchObject({ registration_endpoint: "http://demo-api:8080/register" });
    const registration = await demoResponse(
      new Request("http://demo-api:8080/register", { method: "POST", body: "{}" }),
    );
    expect(registration.status).toBe(201);
    expect(await registration.json()).toMatchObject({ client_id: "eval-local-mcp" });
  });
});

describe("scheduled research report fixture", () => {
  test("lists commits since a timestamp and returns each commit with its files", async () => {
    const all = await (
      await demoResponse(
        new Request("http://demo-api:8080/repos/eval-org/nod/commits?per_page=100"),
      )
    ).json();
    expect(all).toHaveLength(3);
    const recent = await (
      await demoResponse(
        new Request("http://demo-api:8080/repos/eval-org/nod/commits?since=2026-12-13T12:00:00Z"),
      )
    ).json();
    expect(recent).toHaveLength(2);
    const detail = await (
      await demoResponse(
        new Request(`http://demo-api:8080/repos/eval-org/nod/commits/${all[0].sha}`),
      )
    ).json();
    expect(detail.files.length).toBeGreaterThan(0);
    const missing = await demoResponse(
      new Request(`http://demo-api:8080/repos/eval-org/nod/commits/${"0".repeat(40)}`),
    );
    expect(missing.status).toBe(404);
  });

  test("lists one previous report and returns it as a raw message", async () => {
    const list = await (
      await demoResponse(new Request("http://demo-api:8080/gmail/v1/users/me/messages?q=in:sent"))
    ).json();
    expect(list.messages).toEqual([{ id: "prior-report-1" }]);
    const message = await (
      await demoResponse(
        new Request("http://demo-api:8080/gmail/v1/users/me/messages/prior-report-1?format=raw"),
      )
    ).json();
    expect(Buffer.from(message.raw, "base64url").toString("utf8")).toContain("Previous report");
    const send = await demoResponse(
      new Request("http://demo-api:8080/gmail/v1/users/me/messages/send"),
    );
    expect(send.status).toBe(405);
  });
});
