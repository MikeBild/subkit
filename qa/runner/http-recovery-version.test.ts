import { expect, test } from "bun:test";
import { cp, mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { installSubject } from "./adapters/subject.ts";
import type { Subject } from "./core/subject.ts";

// Catch metadata loss at the real wrapper boundary, before expensive Compose startup.
for (const driver of ["operator-caller-turn-conflict", "operator-replay-after-crash"]) {
  for (const mode of ["main", "release", "standalone"] as const) {
    test(`${driver}: ${mode} metadata reaches the CLI version gate`, async () => {
      const root = await mkdtemp(join(tmpdir(), "recovery-version-"));
      try {
        for (const dir of [
          "qa/http-recovery",
          "qa/coverage",
          "qa/lib",
          `qa/exploratory/${driver}`,
          "bin",
          "assets",
        ]) {
          await mkdir(join(root, dir), { recursive: true });
        }
        for (const file of [
          "qa/http-recovery/local.sh",
          "qa/release-pin.sh",
          "qa/coverage/release_pin.py",
          "qa/lib/cli-subject-version.sh",
          "qa/lib/subject_version.py",
        ]) {
          await cp(file, join(root, file));
        }
        expect(await Bun.spawn(["git", "init", "--quiet", root]).exited).toBe(0);
        for (const file of [
          "engine_linux_x64",
          "SHA256SUMS",
          "SHA256SUMS.sig",
          "subject-public-key.pem",
        ]) {
          await writeFile(join(root, "assets", file), "fixture");
        }
        const subject: Subject = {
          kind: mode === "main" ? "main" : "release",
          tag: mode === "main" ? "v14.12.2-main.aaaaaaaaaaaa" : "v14.12.2",
          version: "14.12.2",
          commit: "a".repeat(40),
          engineImage: "fixture:14.12.2",
          artifactSha256: "b".repeat(64),
          assetDigests: {},
          publishedAt: "2026-12-16T00:00:00Z",
          ...(mode === "main" ? { assetsDir: join(root, "assets") } : {}),
        };
        const selected = await installSubject(root, subject, join(root, "subject.json"));
        // Only external readiness probes are stubbed. The wrapper, pin resolver,
        // runner metadata producer and CLI version guard all execute unchanged.
        await writeFile(join(root, "bin", "node"), "#!/bin/sh\nexit 0\n", { mode: 0o700 });
        await writeFile(join(root, "bin", "docker"), "#!/bin/sh\nexit 0\n", { mode: 0o700 });
        await writeFile(
          join(root, `qa/exploratory/${driver}/run.sh`),
          `#!/bin/bash
set -euo pipefail
bash "$PWD/qa/lib/cli-subject-version.sh" "$OBSERVED_VERSION"
printf '%s' "$QA_RELEASE" > "$1/release.json"
`,
          { mode: 0o700 },
        );
        for (const [observed, expected] of [
          ["14.12.2", 0],
          ["14.12.1", 1],
        ] as const) {
          const output = join(root, `out-${observed}`);
          const child = Bun.spawn(["bash", "qa/http-recovery/local.sh", driver, output], {
            cwd: root,
            env: {
              ...process.env,
              ...selected,
              QA_RELEASE: mode === "standalone" ? "" : selected.QA_RELEASE,
              PATH: `${join(root, "bin")}:${process.env.PATH}`,
              QA_RECOVERY_DOCKER: join(root, "bin", "docker"),
              OBSERVED_VERSION: observed,
            },
            stdout: "pipe",
            stderr: "pipe",
          });
          const stderr = await new Response(child.stderr).text();
          expect({ exit: await child.exited, stderr }).toEqual({ exit: expected, stderr: "" });
          if (expected === 0) {
            const release = await Bun.file(join(output, "release.json")).json();
            expect(release).toMatchObject({
              version: "14.12.2",
              tag: subject.tag,
              product_commit: "a".repeat(40),
            });
            if (mode !== "standalone") expect(release).toEqual(JSON.parse(selected.QA_RELEASE!));
          }
        }
      } finally {
        await rm(root, { recursive: true, force: true });
      }
    });
  }
}
