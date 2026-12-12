import { expect, test } from "bun:test";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

for (const mode of ["service", "oauth", "failure"]) {
  test(`local fixture teardown covers the Engine and fixture (${mode})`, async () => {
    const dir = await mkdtemp(join(tmpdir(), "local-fixture-launcher-"));
    try {
      const results = join(dir, "results");
      await mkdir(results);
      await writeFile(
        join(dir, "fixture.mjs"),
        `
        import { writeFileSync } from 'node:fs';
        writeFileSync(process.env.QA_RESULTS + '/arguments.json', JSON.stringify(process.argv.slice(2)));
        writeFileSync(process.env.QA_RESULTS + '/fixture.pid', String(process.pid));
        if (process.env.FIXTURE_MODE === 'failure') process.exit(1);
        console.log('fixture ready');
        setTimeout(() => {}, 10000);
      `,
      );
      const child = Bun.spawn(
        [
          "bash",
          "-ec",
          `
        set -uo pipefail
        umask 077
        source qa/lib/launcher.sh
        source qa/lib/local-fixture-launcher.sh
        QA_RUNTIME="$QA_JOURNEY_DIR/runtime"
        mkdir "$QA_RUNTIME"
        date -u +%s > "$QA_RUNTIME/started"
        sleep 10 &
        QA_ENGINE_PID=$!
        echo "$QA_ENGINE_PID" > "$QA_RESULTS/engine.pid"
        trap qa_launcher_cleanup EXIT
        qa_start_local_fixture "$FIXTURE_MODE"
        kill -0 "$QA_ENGINE_PID" && kill -0 "$QA_FIXTURE_PID"
      `,
        ],
        {
          env: {
            ...process.env,
            QA_JOURNEY_DIR: dir,
            QA_RESULTS: results,
            QA_DATABASE_MODE: "",
            QA_OBJECT_STORAGE_MODE: "",
            FIXTURE_MODE: mode,
            QA_ACCESS_TTL_SECONDS: "23",
          },
          stderr: "pipe",
        },
      );
      const status = await child.exited;
      expect(status === 0, await new Response(child.stderr).text()).toBe(mode !== "failure");
      for (const name of ["engine.pid", "fixture.pid"]) {
        const pid = Number(await readFile(join(results, name), "utf8"));
        expect(pid).toBeGreaterThan(1);
        expect(() => process.kill(pid, 0)).toThrow(/ESRCH|no such process/i);
      }
      const args: string[] = JSON.parse(await readFile(join(results, "arguments.json"), "utf8"));
      const ports = mode === "oauth" ? args.slice(0, 2) : args.slice(0, 1);
      expect(ports.every((port) => Number(port) > 0 && Number(port) <= 65535)).toBe(true);
      expect(new Set(ports).size).toBe(ports.length);
      expect(args.slice(ports.length)).toEqual([
        join(results, "fixture-requests.jsonl"),
        join(dir, "runtime", "fixture-token"),
        ...(mode === "oauth" ? ["23"] : []),
      ]);
      expect(JSON.parse(await readFile(join(results, "process-teardown.json"), "utf8"))).toEqual({
        remaining_processes: 0,
      });
      expect(await Bun.file(join(dir, "runtime", "started")).exists()).toBe(false);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });
}
