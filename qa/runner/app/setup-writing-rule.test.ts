import { expect, test } from "bun:test";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

// Exercise the actual journey against controlled HTTP readbacks: its verdict must
// distinguish an inherited default from a persisted explicit choice.
async function runJourney(fault: "none" | "lost-choice" | "ignored-disable") {
  const directory = await mkdtemp(join(tmpdir(), "setup-writing-rule-"));
  const launch = join(directory, "launch");
  await writeFile(launch, "synthetic-launch-secret");
  let environmentChosen = false;
  let state = {
    default_environment: "dev",
    ask_before_writing: true,
    ask_before_writing_chosen: false,
    first_job: null as string | null,
  };
  const server = Bun.serve({
    hostname: "127.0.0.1",
    port: 0,
    async fetch(request) {
      const path = new URL(request.url).pathname;
      if (path === "/v1/identity/local-session") {
        return Response.json(
          { installation_id: "fixture" },
          { headers: { "set-cookie": "session=synthetic" } },
        );
      }
      if (path.endsWith("/v1/cockpit/bootstrap")) {
        return Response.json({ csrf_token: "synthetic-csrf" });
      }
      if (path.endsWith("/v1/identity/whoami")) return Response.json({ id: "owner" });
      if (path.endsWith("/v1/identity/api-keys")) {
        return Response.json({ plaintext_key: "synthetic-key" }, { status: 201 });
      }
      if (!path.endsWith("/v1/identity/me/setup")) return new Response(null, { status: 404 });
      if (request.method === "PUT") {
        const body = await request.json();
        environmentChosen ||= "default_environment" in body;
        state = { ...state, ...body };
        if ("ask_before_writing" in body) state.ask_before_writing_chosen = true;
        if (fault === "lost-choice" && "first_job" in body) {
          state.ask_before_writing_chosen = false;
        }
        if (fault === "ignored-disable" && body.ask_before_writing === false) {
          state.ask_before_writing = true;
        }
      }
      return Response.json({
        ...state,
        recommended: { default_environment: "dev" },
        unset: environmentChosen
          ? ["approver", "notifications"]
          : ["approver", "default_environment", "notifications"],
      });
    },
  });
  try {
    const process = Bun.spawn(
      ["node", resolve("qa/exploratory/http-setup-environment-and-writing-rule/journey.mjs")],
      {
        env: {
          ...Bun.env,
          QA_BASE: `http://127.0.0.1:${server.port}`,
          QA_LOCAL_LAUNCH: launch,
          QA_RESULTS: directory,
        },
        stdout: "pipe",
        stderr: "pipe",
      },
    );
    expect(await process.exited).toBe(0);
    const report = JSON.parse(await readFile(join(directory, "attempt.json"), "utf8"));
    expect(report.setup_error).toBeUndefined();
    return report.attempts.find(
      (row: { id: string }) =>
        row.id === "http-setup-writing-rule-persists-through-unrelated-update",
    );
  } finally {
    server.stop(true);
    await rm(directory, { recursive: true, force: true });
  }
}

test("bug #1029: writing-rule journey accepts an enabled inherited default", async () => {
  expect((await runJourney("none")).status).toBe("passed");
});

test("writing-rule journey rejects a choice lost during an unrelated update", async () => {
  expect((await runJourney("lost-choice")).status).toBe("failed");
});

test("writing-rule journey rejects an ignored explicit disable", async () => {
  expect((await runJourney("ignored-disable")).status).toBe("failed");
});
