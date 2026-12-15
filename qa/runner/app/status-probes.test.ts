import { expect, test } from "bun:test";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

const journey = "engine-http-status-probes-distinguish-liveness-and-readiness";

for (const scenario of [
  {
    name: "main subject build version (#1398)",
    tag: "v14.11.4-main.7a337e373e37",
    version: "14.11.4",
    want: "passed",
  },
  { name: "published subject", tag: "v14.11.4", version: "14.11.4", want: "passed" },
  { name: "wrong Engine version", tag: "v14.11.4", version: "14.11.3", want: "failed" },
  {
    name: "synthetic tag returned by Engine",
    tag: "v14.11.4-main.7a337e373e37",
    version: "14.11.4-main.7a337e373e37",
    want: "failed",
  },
]) {
  test(`status probes: ${scenario.name}`, async () => {
    const directory = await mkdtemp(join(tmpdir(), "status-probes-"));
    const server = Bun.serve({
      hostname: "127.0.0.1",
      port: 0,
      fetch(request) {
        const path = new URL(request.url).pathname;
        const common = { service: "subkit", version: scenario.version };
        if (path === "/health") {
          return Response.json(
            { status: "ok", ...common },
            { headers: { "cache-control": "no-store" } },
          );
        }
        if (path === "/ready") {
          return Response.json(
            {
              status: "ready",
              ...common,
              checks: { lifecycle: "pass", database: "pass", schema: "pass" },
              llm: "unconfigured",
              failing: [],
            },
            { headers: { "cache-control": "no-store" } },
          );
        }
        return new Response("Not found", { status: 404 });
      },
    });
    try {
      await writeFile(
        join(directory, "release.json"),
        JSON.stringify({
          tag: scenario.tag,
          version: "14.11.4",
          product_commit: "7a337e373e3780e94fbbeb27495785079870d25f",
          asset_digests: { "docker-compose.yml": `sha256:${"0".repeat(64)}` },
        }),
      );
      const child = Bun.spawn(
        ["node", "qa/exploratory/engine-http-probe-artifacts-b/journey.mjs"],
        {
          env: {
            ...process.env,
            QA_RESULTS: directory,
            QA_BASE: `http://127.0.0.1:${server.port}`,
          },
          stdout: "pipe",
          stderr: "pipe",
        },
      );
      expect(await child.exited).toBe(0);
      const report = JSON.parse(await readFile(join(directory, "attempt.json"), "utf8"));
      const result = report.attempts.find((row: { id: string }) => row.id === journey);
      expect(result.status).toBe(scenario.want);
    } finally {
      server.stop(true);
      await rm(directory, { recursive: true, force: true });
    }
  });
}
