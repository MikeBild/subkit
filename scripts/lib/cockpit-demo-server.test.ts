import { describe, expect, test } from "bun:test";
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
