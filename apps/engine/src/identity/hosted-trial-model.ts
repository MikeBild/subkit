import type { Executor } from "../db/index.ts";
import { type PilotRoute, pilotRoute } from "../llm/index.ts";

export type HostedTrialModelConfig = PilotRoute;

export function hostedTrialModelConfig(db: Executor): Promise<HostedTrialModelConfig | null> {
  return pilotRoute(db);
}
