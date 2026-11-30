import { afterAll, beforeAll, expect, test } from "bun:test";
import {
  createHttpTestServer,
  createSecondaryTenant,
  type HttpTestServer,
} from "../../../http/tests/setup.ts";

let ctx: HttpTestServer;
beforeAll(async () => {
  ctx = await createHttpTestServer("skill_authoring");
}, 60000);
afterAll(async () => {
  await ctx?.cleanup();
});
async function request(path: string, body?: object, method = body ? "POST" : "GET") {
  return fetch(`${ctx.baseUrl}/v1/skills${path}`, {
    method,
    headers: { "content-type": "application/json", authorization: `Bearer ${ctx.apiKey}` },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
}
test("a package is reviewed locally, imported as a draft and published with versioned resources", async () => {
  const pkg = {
    skill_md:
      "---\nname: weekly-report\ndescription: Explain weekly report deviations\n---\nMark missing causes as open.",
    resources: [
      { path: "references/rules.md", media_type: "text/markdown", content_base64: "SGVsbG8=" },
    ],
  };
  const inspected = await request("/import", pkg);
  expect(inspected.status).toBe(200);
  expect(await inspected.json()).toMatchObject({ draft_id: null, conflict: false });
  const imported = await request("/import", { ...pkg, preview: false });
  expect(imported.status).toBe(200);
  const { draft_id: id } = await imported.json();
  expect((await request("/import", { ...pkg, preview: false })).status).toBe(409);
  expect(await (await request(`/${id}`)).json()).toMatchObject({ id, status: "draft", version: 1 });
  expect((await request(`/${id}/publish`, { expected_version: 2 })).status).toBe(409);
  const published = await request(`/${id}/publish`, { expected_version: 1 });
  expect(await published.json()).toMatchObject({ id, status: "active", version: 2 });
  const list = await (await request("?view=summary&q=weekly-report")).json();
  expect(list.items[0].body).toBeUndefined();
  expect(list.items[0].description).toBe("Explain weekly report deviations");
  expect(
    await (await request(`/${id}/versions/2/resource?path=references%2Frules.md`)).json(),
  ).toEqual(pkg.resources[0]);
  expect((await request(`/${id}/versions/3/resources`)).status).toBe(404);
  const revision = await (await request(`/${id}/revisions`, { expected_version: 2 })).json();
  expect(revision.status).toBe("draft");
  expect(await (await request(`/${revision.id}/review`)).json()).toMatchObject({
    draft: { id: revision.id },
    original: { id },
    expected_original_version: 2,
    conflict: false,
  });
  expect((await (await request(`/${revision.id}/package`)).json()).resources).toEqual(
    pkg.resources,
  );
  const other = await createSecondaryTenant(ctx, "skill-resource");
  const otherResponse = await fetch(
    `${ctx.baseUrl}/v1/skills/${id}/versions/2/resource?path=references%2Frules.md`,
    { headers: { authorization: `Bearer ${other.admin.apiKey}` } },
  );
  expect(otherResponse.status).toBe(404);
  await request(
    `/${revision.id}`,
    { expected_version: 1, body: "Mark unknown causes explicitly." },
    "PATCH",
  );
  expect((await (await request(`/${id}`)).json()).body).toContain("missing causes");
  expect(
    await (await request(`/${revision.id}/publish`, { expected_version: 2 })).json(),
  ).toMatchObject({ id, version: 3, body: "Mark unknown causes explicitly." });
  expect((await (await request(`/${id}/package`)).json()).resources).toEqual(pkg.resources);
});

test("concurrent revisions require review of the winner and a deleted original cannot be recreated through its draft", async () => {
  const skill = await (
    await request("", {
      title: "Check reports",
      scope: "global",
      body: "Identify missing explanations.",
      status: "active",
    })
  ).json();
  const revise = async (body: string) =>
    (
      await request(`/${skill.id}/revisions`, {
        expected_version: skill.version,
        changes: { body },
      })
    ).json();
  const a = await revise("Explicitly mark missing explanations.");
  const b = await revise("Summarize unresolved changes.");
  expect((await request(`/${a.id}/activate`, {})).status).toBe(409);
  const responses = await Promise.all(
    [a, b].map((draft) => request(`/${draft.id}/publish`, { expected_version: draft.version })),
  );
  expect(responses.map((r) => r.status).sort()).toEqual([200, 409]);
  const remaining = responses[0]!.status === 409 ? a : b;
  expect((await request(`/${skill.id}`, undefined, "DELETE")).ok).toBe(true);
  expect(
    (await request(`/${remaining.id}/publish`, { expected_version: remaining.version })).status,
  ).toBe(409);
});

test("preview rejects stale versions and can produce a baseline on supplied samples", async () => {
  const draft = await (
    await request("", {
      scope: "global",
      title: "Weekly report",
      description: "Explain weekly report deviations",
      body: "Mark missing causes as open.",
      status: "draft",
    })
  ).json();
  const input = {
    id: draft.id,
    example: "Weekly report: sales rose 10 percent. Cause unknown.",
    expected_version: draft.version,
  };
  expect((await request("/preview", { ...input, expected_version: 100 })).status).toBe(409);
  const res = await request("/preview", { ...input, compare_without_skill: true });
  expect(res.status).toBe(200);
  expect(await res.json()).toMatchObject({
    id: draft.id,
    version: draft.version,
    result: expect.any(String),
    baseline: { result: expect.any(String) },
    selection_signals: expect.any(Array),
  });
});
