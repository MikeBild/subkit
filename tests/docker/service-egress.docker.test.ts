import { afterAll, beforeAll, expect, test } from "bun:test";
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { pollUntil } from "../e2e/_helpers/poll.ts";
import { compose, composeDown, type DockerEnv, dockerApi, dockerBoot } from "./_harness.ts";

const image =
  "oven/bun:1.4.5-debian@sha256:3dddea58e1f8f2240eca906b023fedb944f9a8352515a35309fd0c879fe00aaa";
let workspace: DockerEnv;
let network: string;
let tlsDir: string;
let ca: string;

beforeAll(async () => {
  workspace = await dockerBoot();
  const engine = compose(["ps", "-q", "engine"]);
  expect(engine.status).toBe(0);
  network = execFileSync(
    "docker",
    [
      "inspect",
      "--format",
      "{{range $name, $_ := .NetworkSettings.Networks}}{{$name}}{{end}}",
      engine.stdout.trim(),
    ],
    { encoding: "utf8" },
  ).trim();
  tlsDir = mkdtempSync(join(tmpdir(), "subkit-test-egress-"));
  execFileSync(
    "openssl",
    [
      "req",
      "-x509",
      "-newkey",
      "rsa:2048",
      "-nodes",
      "-days",
      "2",
      "-subj",
      "/CN=my-service-name",
      "-addext",
      "subjectAltName=DNS:my-service-name",
      "-keyout",
      join(tlsDir, "server.key"),
      "-out",
      join(tlsDir, "ca.pem"),
    ],
    { stdio: "ignore" },
  );
  ca = readFileSync(join(tlsDir, "ca.pem"), "utf8");
}, 600_000);

afterAll(() => {
  if (tlsDir) rmSync(tlsDir, { recursive: true, force: true });
  composeDown();
});

interface Probe {
  ok: boolean;
  manifest?: { tools: { name: string; description: string }[] };
}

for (const scheme of ["http", "https"]) {
  test(`configured HTTP, GraphQL and MCP connectors reach a neighboring container over ${scheme}`, async () => {
    const fixture = resolve(import.meta.dir, "fixtures/service-egress.ts");
    const id = execFileSync(
      "docker",
      [
        "run",
        "--rm",
        "-d",
        "--network",
        network,
        "--network-alias",
        "my-service-name",
        "-v",
        `${fixture}:/fixture.ts:ro`,
        "-v",
        `${tlsDir}:/tls:ro`,
        "-e",
        `TEST_SCHEME=${scheme}`,
        image,
        "bun",
        "/fixture.ts",
      ],
      { encoding: "utf8", timeout: 180_000 },
    ).trim();
    try {
      await pollUntil(
        () =>
          Bun.spawnSync([
            "docker",
            "exec",
            id,
            "bun",
            "-e",
            'const socket=await Bun.connect({hostname:"127.0.0.1",port:3443,socket:{data(){}}});socket.end()',
          ]).exitCode === 0,
        { label: "egress fixture socket" },
      );
      const tls = scheme === "https" ? { tls: { ca_pem: ca } } : {};
      for (const port of [3443, 8081]) {
        for (const path of ["", "/mcp", "/api/v2/mcp?version=2"]) {
          const url = `${scheme}://my-service-name:${port}${path}`;
          for (const driver of ["http", "graphql", "mcp"]) {
            const probe = await dockerApi<Probe>(workspace, "POST", "/v1/connectors/probe", {
              connector: {
                name: "Sibling service",
                driver,
                base_url: url,
                auth_type: "none",
                config: driver === "mcp" ? { mcp: { transport: "http", ...tls } } : tls,
              },
            });
            expect(probe.status).toBe(200);
            expect(probe.body.ok, JSON.stringify({ driver, url, probe })).toBe(true);
            if (driver === "mcp")
              expect(probe.body.manifest?.tools[0]).toMatchObject({
                name: "ping",
                description: new URL(url).href,
              });
          }
        }
      }
    } finally {
      execFileSync("docker", ["stop", "--timeout", "2", id], { stdio: "ignore" });
    }
  }, 240_000);
}
