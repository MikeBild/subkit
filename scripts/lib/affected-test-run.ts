import path from "node:path";
import { type RunOutcome, testInvocation } from "../../apps/engine/scripts/audit/import-graph.ts";

export async function runAffectedTest(repo: string, file: string): Promise<RunOutcome> {
  const env = { ...process.env, NODE_ENV: "test" };
  env.LLM_PROVIDER ??= "mock";
  const { cwd, target } = testInvocation(file);
  const child = Bun.spawn(["bun", "test", "--timeout", "120000", target], {
    cwd: path.join(repo, cwd),
    env,
    stdout: "pipe",
    stderr: "pipe",
  });
  const [stdout, stderr, exitCode] = await Promise.all([
    new Response(child.stdout).text(),
    new Response(child.stderr).text(),
    child.exited,
  ]);
  return { file, exitCode, output: `${stdout}${stderr}` };
}
