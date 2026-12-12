import type { components } from "@cli-core/engine-api/openapi";

type WorkflowListItem = components["schemas"]["WorkflowListItem"];
type Execution = components["schemas"]["Execution"];
type ChatIdentity = components["schemas"]["ChatIdentity"];

export interface ConfirmedWorkflow {
  workflowId: string;
  name: string;
  authorityId: string;
  version: number | null;
  since: string | null;
}

export function confirmedWorkflows(
  items: readonly Pick<WorkflowListItem, "id" | "name" | "authority_environments">[],
): ConfirmedWorkflow[] {
  return items
    .flatMap((item) => {
      const prod = item.authority_environments.prod;
      if (!prod?.ready_for_new_run || !prod.authority_id) return [];
      return [
        {
          workflowId: item.id,
          name: item.name,
          authorityId: prod.authority_id,
          version: prod.version,
          since: prod.valid_from,
        },
      ];
    })
    .sort((a, b) => (b.since ?? "").localeCompare(a.since ?? ""));
}

export function waitingHeldRuns(
  runs: readonly Pick<Execution, "id" | "source_kind" | "execution_environment">[],
  released: ReadonlySet<string>,
): string[] {
  return runs
    .filter(
      (run) =>
        run.source_kind === "saved" &&
        run.execution_environment === "prod" &&
        !released.has(run.id),
    )
    .map((run) => run.id);
}

export const CHAT_PLATFORMS = ["telegram", "slack", "google_chat", "teams"] as const;
export type ChatPlatform = (typeof CHAT_PLATFORMS)[number];

export interface ConfirmPlace {
  platform: ChatPlatform;
  linkedAt: string | null;
}

export function confirmPlaces(
  identities: readonly Pick<ChatIdentity, "user_id" | "platform" | "linked_at">[] | null,
  userId: string,
  offered: readonly ChatPlatform[],
): ConfirmPlace[] {
  const mine = (identities ?? []).filter((identity) => identity.user_id === userId);
  return CHAT_PLATFORMS.flatMap((platform): ConfirmPlace[] => {
    const linked = mine
      .filter((identity) => identity.platform === platform)
      .map((identity) => identity.linked_at)
      .sort()[0];
    if (linked) return [{ platform, linkedAt: linked }];
    return offered.includes(platform) ? [{ platform, linkedAt: null }] : [];
  });
}
