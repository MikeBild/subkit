import { SETUP_JOBS, type SetupJob } from "@shared/setup-jobs.ts";
import type { WorkspaceLanguage } from "@shared/workspace-language.ts";

export type SetupSampleSession = {
  job: SetupJob;
  language: WorkspaceLanguage;
  definition_digest: string;
};

export function setupSampleSession(raw: unknown): SetupSampleSession | undefined {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return undefined;
  const value = raw as Record<string, unknown>;
  if (
    typeof value.job !== "string" ||
    !SETUP_JOBS.includes(value.job as SetupJob) ||
    (value.language !== "de" && value.language !== "en") ||
    typeof value.definition_digest !== "string" ||
    !/^[a-f0-9]{64}$/.test(value.definition_digest)
  )
    return undefined;
  return {
    job: value.job as SetupJob,
    language: value.language,
    definition_digest: value.definition_digest,
  };
}
