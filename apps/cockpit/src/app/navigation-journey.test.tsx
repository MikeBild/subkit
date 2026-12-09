import { expect } from "bun:test";
import { de, type Journey, journeys, mount } from "./journey-fixtures";
import { NAVIGATION, navigationTarget } from "./navigation";
import { pageRoutes } from "./page-journey-fixtures";
import { ALL_PERMISSIONS, bootstrapFor } from "./workspace-journey-fixtures";

const isolated = journeys(import.meta.path);

const ITEMS = NAVIGATION;
const SHELL = ITEMS.filter((item) => item.place !== "settings");

function current(app: Journey) {
  const pathname = app.dom.window.location.pathname.slice(app.base.length);
  return pathname === "" ? "/" : pathname;
}

function where(app: Journey) {
  return `${current(app)}${app.dom.window.location.search}`;
}

async function walkMenu(installation: boolean) {
  const start = "/workflows";
  const app = await mount(start, {
    installation,
    permissions: ALL_PERMISSIONS,
    routes: pageRoutes("de"),
  });
  expect(current(app)).toBe(start);
  const visited = [where(app)];
  for (const item of SHELL.filter((entry) => entry.path !== start)) {
    await app.click(item.testId);
    expect(where(app)).toBe(navigationTarget(item));
    app.at(current(app));
    expect(app.find(item.testId)?.getAttribute("aria-current")).toBe("page");
    visited.push(where(app));
  }
  for (let index = visited.length - 2; index >= 0; index -= 1) {
    await app.back();
    expect(where(app)).toBe(visited[index] ?? "/");
  }
  for (let index = 1; index < visited.length; index += 1) {
    await app.forward();
    expect(where(app)).toBe(visited[index] ?? "/");
  }
  expect(app.missingKeys()).toEqual([]);
}

async function deepLink(installation: boolean, path: string) {
  const app = await mount(path, {
    installation,
    permissions: ALL_PERMISSIONS,
    routes: pageRoutes("de"),
  });
  expect(where(app)).toBe(path);
  app.at(current(app));
  expect(app.find("cockpit-shell")).not.toBeNull();
  expect(app.missingKeys()).toEqual([]);
}

isolated("Navigation › every menu item, back and forward under the plain cockpit", async () => {
  await walkMenu(false);
});

isolated("Navigation › every menu item, back and forward under an installation", async () => {
  await walkMenu(true);
});

isolated("Navigation › test responses stay visible across pages", async () => {
  const app = await mount("/workflows", {
    routes: pageRoutes("de", {
      "/v1/cockpit/bootstrap": () => ({
        ...bootstrapFor("de", ALL_PERMISSIONS),
        ai_access: {
          configured: true,
          provider: "mock",
          model: null,
          own_key: false,
          test_responses: "enabled",
        },
      }),
    }),
  });
  expect(app.find("ai-test-responses")?.textContent).toBe(de("settings.ai.testResponsesEnabled"));
  await app.click("nav-chat");
  app.at("/chat");
  expect(app.find("ai-test-responses")?.getAttribute("data-tone")).toBe("warn");
});

for (const item of ITEMS) {
  const target = navigationTarget(item);
  isolated(`Deep link › ${target} opens directly under the plain cockpit`, async () => {
    await deepLink(false, target);
  });
  isolated(`Deep link › ${target} opens directly under an installation`, async () => {
    await deepLink(true, target);
  });
}

isolated("Navigation › the start address opens the chat", async () => {
  const app = await mount("/", { permissions: ALL_PERMISSIONS, routes: pageRoutes("de") });
  expect(current(app)).toBe("/chat");
  expect(app.find("nav-chat")?.getAttribute("aria-current")).toBe("page");
});
