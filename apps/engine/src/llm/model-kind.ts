export { isChatModelId } from "@shared/model-role-capability.ts";

const DATED = /-(?:\d{4}-\d{2}-\d{2}|\d{8})$/;

export function withoutDatedDuplicates(models: readonly string[]): string[] {
  const all = new Set(models);
  return models.filter((model) => !(DATED.test(model) && all.has(model.replace(DATED, ""))));
}
