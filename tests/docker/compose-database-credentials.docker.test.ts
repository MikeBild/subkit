import { expect, test } from "bun:test";
import { randomUUID } from "node:crypto";
import { userInfo } from "node:os";
import { resolve } from "node:path";

test.each([
  { kind: "generated", password: "" },
  { kind: "supplied", password: "test-@:/?#% $ special" },
])(
  "PostgreSQL accepts the $kind engine credential across a restart",
  async ({ password }) => {
    const project = `subkit-db-test-${randomUUID()}`;
    const prefix = [
      "docker",
      "compose",
      "--env-file",
      "/dev/null",
      "-f",
      resolve(import.meta.dir, "../../docker-compose.yml"),
      "-p",
      project,
    ];
    const compose = async (...args: string[]) => {
      const process = Bun.spawn([...prefix, ...args], {
        env: {
          ...Bun.env,
          DOCKER_CONFIG: Bun.env.DOCKER_CONFIG ?? resolve(userInfo().homedir, ".docker"),
          MASTER_KEY: "",
          SUBKIT_DB_PASSWORD: password,
          SUBKIT_DB_PORT: "0",
        },
        stdout: "pipe",
        stderr: "pipe",
      });
      const [status, stdout, stderr] = await Promise.all([
        process.exited,
        new Response(process.stdout).text(),
        new Response(process.stderr).text(),
      ]);
      expect(status, stderr).toBe(0);
      return stdout.trim();
    };
    const verify = () =>
      compose(
        "run",
        "--rm",
        "--no-deps",
        "--user",
        "1001:1001",
        "--entrypoint",
        "sh",
        "secrets-init",
        "-ec",
        [
          'psql "$(cat /var/lib/subkit/keys/database.url)" -XAtqc "SELECT current_user"',
          "cd /var/lib/subkit/keys",
          'test "$(wc -c < object-store.key)" -eq 64',
          "sha256sum database.url object-store.key",
        ].join("; "),
      );
    try {
      await compose("create", "object-store");
      await compose("up", "-d", "--wait", "postgres");
      const first = await verify();
      expect(first.split("\n")[0]).toBe("subkit");
      await compose("run", "--rm", "--no-deps", "secrets-init");
      await compose("restart", "postgres");
      await compose("up", "-d", "--wait", "postgres");
      expect(await verify()).toBe(first);
    } finally {
      await compose("down", "-v");
    }
  },
  120_000,
);
