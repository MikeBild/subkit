import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { parseVerdictState, type VerdictState } from "../core/lost-verdicts.ts";
import { capture } from "./system.ts";

/** The artifact and its file, as the report job of journeys.yml uploads them. */
const ARTIFACT = "suite-verdicts";
const FILE = "suite-verdicts.json";

interface Artifact {
  readonly expired: boolean;
  readonly created_at: string;
  readonly workflow_run: {
    readonly id: number;
    readonly repository_id: number;
    readonly head_repository_id: number;
  } | null;
}

/** The state the latest other run left, or null when there is none yet. A fork's artifact never counts. */
export async function previousVerdictState(
  repo: string,
  runId: string,
  cwd: string,
): Promise<VerdictState | null> {
  const { artifacts } = JSON.parse(
    await capture(
      ["gh", "api", `repos/${repo}/actions/artifacts?name=${ARTIFACT}&per_page=100`],
      cwd,
    ),
  ) as { artifacts: Artifact[] };
  const latest = artifacts
    .flatMap(({ expired, created_at, workflow_run: run }) =>
      !expired && run && run.head_repository_id === run.repository_id && String(run.id) !== runId
        ? [{ run: run.id, created: Date.parse(created_at) }]
        : [],
    )
    .sort((a, b) => b.created - a.created)[0];
  if (!latest) return null;
  const folder = await mkdtemp(join(tmpdir(), "suite-verdicts-"));
  try {
    await capture(
      ["gh", "run", "download", String(latest.run), "-R", repo, "-n", ARTIFACT, "-D", folder],
      cwd,
    );
    return parseVerdictState(JSON.parse(await readFile(join(folder, FILE), "utf8")));
  } finally {
    await rm(folder, { recursive: true, force: true });
  }
}
