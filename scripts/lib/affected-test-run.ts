import path from "node:path";
import { type RunOutcome, testInvocation } from "../../apps/engine/scripts/audit/import-graph.ts";
import { runIsolatedTestFile } from "../../apps/subkit/src/tests/run-isolated-test-file.ts";

const FILE_DEADLINE_MS = 30 * 60_000;

export async function runAffectedTest(repo: string, file: string): Promise<RunOutcome> {
  const { cwd, target } = testInvocation(file);
  const chunks: Buffer[] = [];
  let exitCode: number | null = null;
  try {
    await runIsolatedTestFile(target, {
      cwd: path.join(repo, cwd),
      deadlineMs: FILE_DEADLINE_MS,
      onOutput: (chunk) => chunks.push(chunk),
      onTerminal: (terminal) => {
        exitCode = terminal.exitCode;
      },
    });
    return { file, exitCode: 0, output: Buffer.concat(chunks).toString("utf8") };
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error);
    return {
      file,
      exitCode: exitCode !== null && exitCode !== 0 ? exitCode : 1,
      output: `${Buffer.concat(chunks).toString("utf8")}\n${reason}\n`,
    };
  }
}
