import { expect, test } from "bun:test";
import { cp, mkdir, mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { executeSuite } from "./adapters/suite.ts";
import type { Suite } from "./core/catalog.ts";
import { assessSuite } from "./core/outcome.ts";
import type { Subject } from "./core/subject.ts";

const root = new URL("../../", import.meta.url).pathname;
const id = "category-alias-accepts-eighty-unicode-characters";
const journey = "qa/cli/catalog-audit";

test("QA-3 AC-5: unavailable database records a blocked verdict and removes the runtime", async () => {
  const dir = await mkdtemp(join(tmpdir(), "qa-prerequisites-"));
  try {
    const checkout = join(dir, "repo");
    const bin = join(dir, "bin");
    await mkdir(bin);
    for (const path of [
      journey,
      "qa/lib",
      "qa/release.py",
      "qa/release-pin.sh",
      "qa/release-public-key.pem",
      "qa/provider-suites/compose-teardown.sh",
    ]) {
      await mkdir(dirname(join(checkout, path)), { recursive: true });
      await cp(join(root, path), join(checkout, path), { recursive: true });
    }
    const init = Bun.spawnSync(
      [
        "bash",
        "-c",
        "git init -q && git add . && git -c user.name=Test -c user.email=test@example.test -c core.hooksPath=/dev/null commit -qm fixture",
      ],
      { cwd: checkout },
    );
    expect(init.exitCode).toBe(0);
    // Release retrieval is external; keep startup, receipt reading and cleanup real.
    await writeFile(
      join(bin, "python3"),
      `#!/bin/bash
case "$1" in
 */release_pin.py) echo 'export QA_PIN_TAG=fixture QA_PIN_COMMIT=fixture QA_PIN_ENGINE_IMAGE=fixture' ;;
 qa/release.py)
 mkdir -p "$QA_RUNTIME/evidence"
 printf fixture > "$QA_RUNTIME/assets/engine_linux_x64"
 digest=$(sha256sum "$QA_RUNTIME/assets/engine_linux_x64" | cut -d ' ' -f1)
 printf '{"product_commit":"fixture","asset_digests":{"engine_linux_x64":"%s"}}' "$digest" > "$QA_RUNTIME/evidence/release.json"
 ;;
 *) exit 91 ;;
esac
`,
      { mode: 0o755 },
    );
    await writeFile(join(bin, "docker"), '#!/bin/bash\necho "Docker unavailable" >&2\nexit 77\n', {
      mode: 0o755,
    });
    const suite: Suite = {
      kind: "launcher",
      platform: "linux-x64",
      subjects: ["main"],
      command: ["bash", `${journey}/local.sh`],
      cases: [id],
      budgetMinutes: 1,
    };
    const execution = await executeSuite("review", suite, {
      journeys: [],
      root: checkout,
      workDir: join(dir, "work"),
      subject: { commit: "fixture", tag: "fixture" } as Subject,
      subjectEnv: {
        PATH: `${bin}:${process.env.PATH}`,
        QA_RUNTIME_PARENT: dir,
        QA_EXTERNAL_DATABASE_URL: "",
        DATABASE_URL: "",
        SUBKIT_COVERAGE_OWNED_DATABASE_URL: "",
        QA_DATABASE_MODE: "",
        QA_OBJECT_STORAGE_MODE: "",
      },
      ports: [0, 0, 0],
      only: [id],
    });
    const result = assessSuite(suite, execution.run);
    expect(result.cases).toHaveLength(1);
    expect(result.cases[0]?.status).toBe("blocked");
    expect(result.cases[0]?.actual).toMatch(/PostgreSQL.*Docker/);
    expect(result.outcome).toBe("blocked");
    expect(execution.run.exitCode).toBe(77);
    expect(
      JSON.parse(await readFile(join(execution.evidenceDir, "result.json"), "utf8")).attempts,
    ).toHaveLength(1);
    expect((await readdir(dir)).filter((name) => name.startsWith("journey-runtime."))).toEqual([]);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
