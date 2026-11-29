import type { ModelRoute, ModelRouteTarget } from "../../llm/types.ts";

export function resolveConversationAttemptRoutes(
  route: ModelRoute,
  seedModel: string,
): ModelRouteTarget[] {
  if (route.targets) return route.targets;
  const attempts: ModelRouteTarget[] = [{ model: seedModel, provider: route.provider }];
  if (route.fallback && route.fallback !== seedModel) {
    attempts.push({ model: route.fallback, provider: route.fallback_provider });
  }
  return attempts;
}
