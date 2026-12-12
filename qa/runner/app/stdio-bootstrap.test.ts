import { expect, test } from "bun:test";
import { copyFile, mkdir, mkdtemp, readFile, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

test("bug #1051: second-admin journey bootstraps with explicit mock AI access", async () => {
  const results = await mkdtemp(join(await realpath(tmpdir()), "stdio-bootstrap-"));
  const requests: Array<{ path: string; method: string; body: unknown }> = [];
  const server = Bun.serve({
    hostname: "127.0.0.1",
    port: 0,
    async fetch(request) {
      requests.push({
        path: new URL(request.url).pathname,
        method: request.method,
        body: await request.json(),
      });
      // Stop after capturing setup; the real MCP flow is verified by the remote journey.
      return Response.json({ code: "test_stop" }, { status: 503 });
    },
  });
  let child: ReturnType<typeof Bun.spawn> | undefined;
  try {
    await writeFile(join(results, "qa-commit.txt"), "a".repeat(40));
    const journeyPath =
      "qa/exploratory/second-admin-confirms-stdio-mcp-command-on-multi-user-engine/journey.mjs";
    // The launcher normally writes the release pin. Isolate that metadata from the checkout.
    for (const path of [journeyPath, "qa/lib/product-journey.mjs", "qa/lib/stdio-journey.mjs"]) {
      const target = join(results, path);
      await mkdir(join(target, ".."), { recursive: true });
      await copyFile(path, target);
    }
    await mkdir(join(results, "qa/coverage"), { recursive: true });
    await writeFile(
      join(results, "qa/coverage/release-pin.json"),
      JSON.stringify({ commit: "a".repeat(40) }),
    );
    const spawned = Bun.spawn(["node", join(results, journeyPath)], {
      env: {
        ...process.env,
        QA_BASE: `http://127.0.0.1:${server.port}`,
        QA_RESULTS: results,
        QA_BOOTSTRAP_KEY: "synthetic-bootstrap-key",
      },
      stdout: "pipe",
      stderr: "pipe",
    });
    child = spawned;
    const stderr = await new Response(spawned.stderr).text();
    expect(await spawned.exited, stderr).toBe(0);
    const receipt = JSON.parse(await readFile(join(results, "attempt.json"), "utf8"));
    expect(receipt.http).toHaveLength(1);
    expect(receipt.http[0]).toMatchObject({
      method: "POST",
      path: "/v1/bootstrap/complete",
      status: 503,
    });
    expect(requests).toEqual([
      {
        path: "/v1/bootstrap/complete",
        method: "POST",
        body: {
          token: "synthetic-bootstrap-key",
          admin_email: "qa-stdio-admin-a@example.test",
          tenant_name: "QA stdio confirmation",
          llm_provider: "mock",
          llm_api_key: "mock",
        },
      },
    ]);
  } finally {
    child?.kill();
    server.stop(true);
    await rm(results, { recursive: true, force: true });
  }
});
