export interface AiConnectionSummary {
  id: string;
  name: string;
  kind: string;
}

export type WebSearchGapCode = "web_search_connection_missing" | "web_search_capability_missing";

export interface WebSearchCapabilityGap {
  step_id: string;
  code: WebSearchGapCode;
  connection: string;
  message: string;
  offer: string;
}

const CAPABLE_KINDS: ReadonlySet<string> = new Set(["openai", "anthropic"]);

function isCapable(connection: AiConnectionSummary): boolean {
  return CAPABLE_KINDS.has(connection.kind);
}

function findConnection(
  ref: string,
  connections: readonly AiConnectionSummary[],
): AiConnectionSummary | null {
  const id = ref.trim();
  const name = id.toLowerCase();
  return (
    connections.find((c) => c.id === id) ??
    connections.find((c) => c.name.toLowerCase() === name) ??
    null
  );
}

function webSearchSteps(definition: unknown): Array<{ id: string; connection: string }> {
  const steps = (definition as { steps?: unknown } | null)?.steps;
  if (!Array.isArray(steps)) return [];
  return steps.flatMap((raw) => {
    const step = raw as { id?: unknown; kind?: unknown; connection?: unknown } | null;
    return step?.kind === "web_search" && typeof step.id === "string"
      ? [{ id: step.id, connection: typeof step.connection === "string" ? step.connection : "" }]
      : [];
  });
}

const CONNECT_OFFER =
  "Offer to connect an OpenAI or Anthropic model under Settings › AI, then name it in the step's connection.";

function offerFor(capable: AiConnectionSummary | undefined): string {
  return capable
    ? `Offer to use the AI connection "${capable.name}" (${capable.kind}), which can search the web, as the step's connection.`
    : CONNECT_OFFER;
}

export function webSearchCapabilityGaps(
  definition: unknown,
  connections: readonly AiConnectionSummary[],
): WebSearchCapabilityGap[] {
  const capable = connections.find(isCapable);
  return webSearchSteps(definition).flatMap(({ id, connection }): WebSearchCapabilityGap[] => {
    const found = findConnection(connection, connections);
    if (found && isCapable(found)) return [];
    if (!capable && !found)
      return [
        {
          step_id: id,
          code: "web_search_capability_missing" as const,
          connection,
          message: `This workspace has no OpenAI or Anthropic AI connection, so the web_search step "${id}" cannot run.`,
          offer: CONNECT_OFFER,
        },
      ];
    if (found)
      return [
        {
          step_id: id,
          code: "web_search_capability_missing" as const,
          connection,
          message: `The AI connection "${found.name}" (${found.kind}) cannot search the web, so the web_search step "${id}" cannot run.`,
          offer: offerFor(capable),
        },
      ];
    return [
      {
        step_id: id,
        code: "web_search_connection_missing" as const,
        connection,
        message: `The web_search step "${id}" names the AI connection "${connection}", which does not exist in this workspace.`,
        offer: offerFor(capable),
      },
    ];
  });
}
