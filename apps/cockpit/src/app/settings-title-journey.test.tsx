import { expect } from "bun:test";
import { journeys, mount } from "./journey-fixtures";
import { pageRoutes } from "./page-journey-fixtures";
import { ALL_PERMISSIONS } from "./workspace-journey-fixtures";

const isolated = journeys(import.meta.path);

isolated("Settings › each area shows its own name as the title under Einstellungen", async () => {
  const app = await mount("/settings?area=ai", {
    permissions: ALL_PERMISSIONS,
    routes: pageRoutes("de"),
  });
  const title = app.find("settings-area-title")?.querySelector("h1")?.textContent;
  expect(title).toBe("KI & Modelle");
  expect(app.find("shell-context")?.textContent).toBe("Einstellungen › KI & Modelle");
  expect(app.find("nav-settings")?.getAttribute("aria-current")).toBe("page");
  expect(app.missingKeys()).toEqual([]);
});
