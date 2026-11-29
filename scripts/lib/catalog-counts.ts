export function catalogCounts(
  templates: ReadonlyArray<{ recipes?: ReadonlyArray<{ deprecated?: boolean }> }>,
) {
  return {
    templates: templates.length,
    recipes: templates.reduce(
      (count, template) =>
        count + (template.recipes ?? []).filter((recipe) => !recipe.deprecated).length,
      0,
    ),
  };
}
