import type { Executor } from "../db/index.ts";
import { listAiConnections } from "../llm/index.ts";
import {
  type WebSearchCapabilityGap,
  webSearchCapabilityGaps,
} from "./core/web-search-capability.ts";

function hasWebSearchStep(definition: { steps: ReadonlyArray<unknown> }): boolean {
  return definition.steps.some(
    (step) => (step as { kind?: unknown } | null)?.kind === "web_search",
  );
}

export async function loadWebSearchCapabilityGaps(
  db: Executor,
  tenantId: string,
  definition: { steps: ReadonlyArray<unknown> },
): Promise<WebSearchCapabilityGap[]> {
  if (!hasWebSearchStep(definition)) return [];
  const connections = await listAiConnections(db, tenantId);
  return webSearchCapabilityGaps(
    definition,
    connections.map(({ id, name, kind }) => ({ id, name, kind })),
  );
}
