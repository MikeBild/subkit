import { expect, test } from "bun:test";
import { mkdir, mkdtemp, readdir, readFile, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

const ids = [
  "cli-correct-invalid-upload-owner-before-transmitting-file",
  "cli-deliver-export-with-declared-media-type",
];
for (const id of ids) {
  test(`missing Python writes blocked receipt: ${id}`, async () => {
    const dir = await mkdtemp(join(tmpdir(), "qa13-runtime-"));
    try {
      for (const command of ["mkdir", "dirname", "rm", "mktemp"]) {
        await symlink(Bun.which(command)!, join(dir, command));
      }
      const child = Bun.spawn(["/bin/bash", "qa/cli/upload-managed.sh", id, join(dir, "out")], {
        env: { ...process.env, PATH: dir },
        stdout: "pipe",
        stderr: "pipe",
      });
      expect(await child.exited).toBe(77);
      const receipt = JSON.parse(await readFile(join(dir, "out/spec-results.json"), "utf8"));
      expect(receipt.cases[0]).toMatchObject({ id, status: "blocked" });
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });
  test(`interruption removes owned temporary files: ${id}`, async () => {
    const dir = await mkdtemp(join(tmpdir(), "qa13-signal-"));
    let child: ReturnType<typeof Bun.spawn> | undefined;
    try {
      await mkdir(join(dir, "qa"), { recursive: true });
      await mkdir(join(dir, "temp"));
      await symlink(resolve("qa/cli"), join(dir, "qa/cli"));
      await writeFile(join(dir, "qa/release.sh"), "exit 0\n");
      await writeFile(join(dir, "subkit-linux-x64"), "#!/bin/sh\nsleep 30\n", { mode: 0o700 });
      child = Bun.spawn(
        ["setsid", "bash", resolve("qa/cli/upload-managed.sh"), id, join(dir, "out")],
        {
          cwd: dir,
          env: { ...process.env, TMPDIR: join(dir, "temp"), QA_RUNTIME: dir, QA_RELEASE: "{}" },
          stdout: "pipe",
          stderr: "pipe",
        },
      );
      let ready = false;
      for (let n = 0; n < 200; n++) {
        const files = await readdir(join(dir, "temp"), { recursive: true });
        if (files.some((file) => file.endsWith("config.json"))) {
          ready = true;
          break;
        }
        await Bun.sleep(25);
      }
      expect(ready).toBe(true);
      process.kill(-child.pid, "SIGTERM");
      await child.exited;
      expect(await readdir(join(dir, "temp"))).toEqual([]);
      const teardown = JSON.parse(await readFile(join(dir, "out/teardown.json"), "utf8"));
      expect(teardown.cleanup_verified).toBe(true);
    } finally {
      if (child) {
        try {
          process.kill(-child.pid, "SIGKILL");
        } catch {}
      }
      await rm(dir, { recursive: true, force: true });
    }
  }, 10000);
}
