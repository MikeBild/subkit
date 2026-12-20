import { afterEach, expect, spyOn, test } from "bun:test";
import { type ReleaseSubject, sofakitClient } from "../../qa/runner/adapters/sofakit.ts";
import type { VerificationProfile } from "../../qa/runner/core/plan.ts";

const release: ReleaseSubject = {
  release: "v1",
  revision: "a".repeat(40),
  runnerRevision: "b".repeat(40),
  platform: "linux-x64",
  artifactSha256: "c".repeat(64),
};
const profile: VerificationProfile = {
  id: "cli-workflow-documents",
  version: "1",
  repo: "example/repo",
  journeys: [
    {
      id: "cli-workflow-documents",
      platform: "linux-x64",
      triggers: ["manual"],
      budgetMinutes: 10,
      retry: { maxAttempts: 2, backoffSeconds: 300 },
    },
  ],
};
const task = { number: 1570, finding: "cli-workflow-documents", fixRevision: "f".repeat(40) };
const ticket = { id: "ticket-1", receiptPath: "/verification/ticket-1/receipt", receiptToken: "t" };
const client = () =>
  sofakitClient({ baseUrl: "https://broker.test", token: "admin-token", repo: "example/repo" });

let transport: ReturnType<typeof spyOn> | undefined;
let sleep: ReturnType<typeof spyOn> | undefined;
afterEach(() => {
  transport?.mockRestore();
  sleep?.mockRestore();
});
function intercept(handler: (path: string, body: Record<string, unknown>) => Response) {
  const requests: { path: string; body: Record<string, unknown> }[] = [];
  sleep = spyOn(Bun, "sleep").mockResolvedValue(undefined);
  transport = spyOn(globalThis, "fetch").mockImplementation(async (url, init) => {
    const path = new URL(String(url)).pathname;
    const body = JSON.parse(String(init?.body)) as Record<string, unknown>;
    requests.push({ path, body });
    return handler(path, body);
  });
  return requests;
}

test("bug #1602: a retest of an issue without a factory task opens an unbound ticket", async () => {
  const requests = intercept((path) =>
    path === "/verification/trigger"
      ? Response.json({ error: "task_not_found" }, { status: 404 })
      : Response.json(ticket),
  );
  expect(await client().openRetest(profile, "manual", "retest-1570-sha", release, task)).toEqual(
    ticket,
  );
  expect(requests.map((request) => request.path)).toEqual([
    "/verification/trigger",
    "/verification/initial",
  ]);
  expect(requests[1]?.body).toEqual({
    profile,
    trigger: {
      kind: "manual",
      occurrence: "retest-1570-sha",
      journey: "cli-workflow-documents",
      platform: "linux-x64",
      release,
    },
  });
});

test("bug #1602: a retest of an issue with a factory task stays bound to the task", async () => {
  const requests = intercept(() => Response.json(ticket));
  expect(await client().openRetest(profile, "manual", "retest-1", release, task)).toEqual(ticket);
  expect(requests).toHaveLength(1);
  expect(requests[0]?.path).toBe("/verification/trigger");
  expect((requests[0]?.body.trigger as { task?: unknown }).task).toEqual(task);
});

for (const [status, body] of [
  [404, { error: "profile_not_found" }],
  [404, "not json"],
  [403, { error: "task_not_found" }],
  [409, { error: "conflict" }],
] as const) {
  test(`bug #1602: other trigger rejections (${status} ${JSON.stringify(body)}) still fail`, async () => {
    const requests = intercept(() =>
      typeof body === "string" ? new Response(body, { status }) : Response.json(body, { status }),
    );
    await expect(client().openRetest(profile, "manual", "retest-1", release, task)).rejects.toThrow(
      `/verification/trigger answered ${status}`,
    );
    expect(requests.map((request) => request.path)).toEqual(["/verification/trigger"]);
  });
}

test("bug #1602: an unbound fallback that is rejected too reports the broker's answer", async () => {
  intercept((path) =>
    path === "/verification/trigger"
      ? Response.json({ error: "task_not_found" }, { status: 404 })
      : Response.json({ error: "profile_invalid" }, { status: 422 }),
  );
  await expect(client().openRetest(profile, "manual", "retest-1", release, task)).rejects.toThrow(
    "/verification/initial answered 422",
  );
});
