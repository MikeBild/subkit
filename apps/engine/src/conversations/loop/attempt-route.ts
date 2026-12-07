import type { ModelRoute, ModelRouteTarget } from "../../llm/types.ts";

export function resolveConversationAttemptRoutes(
  route: ModelRoute,
  seedModel: string,
  options: { require_tools?: boolean } = {},
): ModelRouteTarget[] {
  if (route.targets) {
    const eligible = options.require_tools
      ? route.targets.filter((target) => target.text_only !== true)
      : route.targets;
    return eligible.length > 0 ? eligible : route.targets;
  }
  const attempts: ModelRouteTarget[] = [
    {
      model: seedModel,
      provider: route.provider,
      ...(route.connection_id ? { connection_id: route.connection_id } : {}),
      ...(route.funded_trial ? { funded_trial: true } : {}),
    },
  ];
  if (route.fallback && route.fallback !== seedModel) {
    attempts.push({
      model: route.fallback,
      provider: route.fallback_provider,
      ...(route.fallback_connection_id ? { connection_id: route.fallback_connection_id } : {}),
    });
  }
  return attempts;
}
