import { expect } from "bun:test";
import { journeys, mount } from "@/app/journey-fixtures";
import { ALL_PERMISSIONS } from "@/app/workspace-journey-fixtures";
import type { Locale } from "@/lib/i18n";

const isolated = journeys(import.meta.path);

async function pendingCategories(locale: Locale) {
  const app = await mount("/skills", {
    locale,
    permissions: ALL_PERMISSIONS,
    routes: { "/v1/categories": () => new Promise<never>(() => {}) },
  });
  app.at("/skills");
  await app.press("kn-menu");
  await app.press("kn-categories");
  const sheet = app.find("catalog-categories-sheet");
  expect(sheet).not.toBeNull();
  expect(sheet?.querySelector("#catalog-categories-search")).not.toBeNull();
  const loading = app.find("catalog-categories-loading");
  expect(loading?.getAttribute("aria-busy")).toBe("true");
  const rows = loading?.querySelectorAll("[data-slot=category-rows-skeleton] > li") ?? [];
  expect(rows.length).toBe(5);
  expect(rows[0]?.className).toBe("flex flex-wrap items-center justify-between gap-3 py-3");
  expect(sheet?.textContent).not.toContain(app.t("catalogCategories.noMatches"));
  expect(app.missingKeys()).toEqual([]);
}

isolated("Catalog categories (de) › the sheet keeps its search and shows rows while loading", () =>
  pendingCategories("de"),
);

isolated("Catalog categories (en) › the sheet keeps its search and shows rows while loading", () =>
  pendingCategories("en"),
);
