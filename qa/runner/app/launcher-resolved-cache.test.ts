import { expect, test } from "bun:test";
import { createHash } from "node:crypto";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

for (const corrupt of [false, true]) {
  test(`resolved Engine launcher validates cached bytes before database startup (corrupt=${corrupt})`, async () => {
    const dir = await mkdtemp(join(tmpdir(), "resolved-engine-"));
    const cache = join(dir, "cache");
    const results = join(dir, "results");
    const digest = createHash("sha256").update("verified fixture").digest("hex");
    try {
      await mkdir(cache);
      await mkdir(results);
      await writeFile(
        join(cache, "engine_linux_x64"),
        corrupt ? "wrong fixture" : "verified fixture",
      );
      await writeFile(
        join(results, "release.json"),
        JSON.stringify({
          tag: "v1.0.0",
          engine_image: "resolved-image",
          asset_digests: { engine_linux_x64: `sha256:${digest}` },
        }),
      );
      const child = Bun.spawn(
        [
          "bash",
          "-ec",
          `
        set -uo pipefail
        source qa/lib/launcher.sh
        QA_PIN_ENGINE_IMAGE=fallback QA_LAUNCHER_PROJECT=fixture QA_LAUNCHER_COMPOSE=()
        qa_database_up() { printf '%s' "$SUBKIT_IMAGE" > "$QA_RESULTS/image"; exit 0; }
        qa_launcher_start_engine --resolved-cache
      `,
        ],
        {
          env: {
            ...process.env,
            QA_SUBJECT: "",
            QA_RUNTIME: dir,
            QA_RESULTS: results,
            QA_RELEASE_CACHE: cache,
          },
        },
      );
      const status = await child.exited;
      expect(status === 0).toBe(!corrupt);
      if (corrupt) {
        expect(await Bun.file(join(results, "image")).exists()).toBe(false);
      } else {
        expect(await readFile(join(results, "image"), "utf8")).toBe("resolved-image");
        expect((await readFile(join(results, "engine-binary.sha256"), "utf8")).trim()).toBe(digest);
      }
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });
}
