import { expect, test } from "bun:test";
import { userInfo } from "node:os";
import { resolve } from "node:path";

function createCompose(project: string, env: Record<string, string> = {}) {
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
  return async (...args: string[]) => {
    const process = Bun.spawn([...prefix, ...args], {
      env: {
        ...Bun.env,
        DOCKER_CONFIG: Bun.env.DOCKER_CONFIG ?? resolve(userInfo().homedir, ".docker"),
        MASTER_KEY: "",
        SUBKIT_DB_PORT: "0",
        ...env,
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
}

test.each([
  { kind: "generated", password: "" },
  { kind: "supplied", password: "test-@:/?#% $ special" },
])(
  "PostgreSQL accepts the $kind engine credential across a restart",
  async ({ kind, password }) => {
    const project = `subkit-db-test-${process.pid}-${kind}`;
    const compose = createCompose(project, { SUBKIT_DB_PASSWORD: password });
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

test("SeaweedFS reads a repaired legacy object-store identity without rotating it", async () => {
  const project = `subkit-object-store-test-${process.pid}`;
  const compose = createCompose(project);
  try {
    await compose("up", "-d", "--wait", "object-store");
    await compose(
      "exec",
      "-T",
      "object-store",
      "sh",
      "-ec",
      [
        "cp /data/.subkit/s3.json /data/.subkit/.s3-before-repair.json",
        "chown 0:0 /data/.subkit /data/.subkit/s3.json",
        "chmod 700 /data/.subkit",
        "chmod 600 /data/.subkit/s3.json",
      ].join("; "),
    );
    await compose("stop", "object-store");
    await compose("run", "--rm", "--no-deps", "secrets-init");
    await compose(
      "run",
      "--rm",
      "--no-deps",
      "--entrypoint",
      "sh",
      "object-store",
      "-ec",
      "cmp /data/.subkit/.s3-before-repair.json /data/.subkit/s3.json",
    );
    await compose(
      "run",
      "--rm",
      "--no-deps",
      "--user",
      "1000:1000",
      "--entrypoint",
      "sh",
      "object-store",
      "-ec",
      [
        'test "$(id -u):$(id -g)" = "1000:1000"',
        'test "$(stat -c %u:%g:%a /data/.subkit)" = "1000:1000:700"',
        'test "$(stat -c %u:%g:%a /data/.subkit/s3.json)" = "1000:1000:600"',
        "test -r /data/.subkit/s3.json",
      ].join("; "),
    );
    await compose("up", "-d", "--wait", "object-store");
  } finally {
    await compose("down", "-v");
  }
}, 120_000);
