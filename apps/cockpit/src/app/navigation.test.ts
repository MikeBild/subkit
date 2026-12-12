import { describe, expect, test } from "bun:test";
import { translate } from "@/lib/i18n";
import {
  ATTENTION_READ_PERMISSIONS,
  homePath,
  NAVIGATION,
  navigationItem,
  navigationTarget,
  navigationVisible,
  settingsActive,
  visibleNavigation,
  visibleRail,
} from "./navigation";

const ALL = [
  "conversation:read",
  "intake:read",
  "workflow:read",
  "task:read",
  "audit:read",
  "connector:read",
  "knowledge:read",
  "skill:read",
  "file:read",
  "stats:read",
  "api_key:read",
];

const rail = (permissions: readonly string[]) =>
  visibleRail(permissions).map((item) => `${item.place}:${item.id}`);

describe("rail", () => {
  test("lists exactly Chat, Eingang, Workflows, Agenten, then Tresor and Audit as the quiet group", () => {
    expect(rail(ALL)).toEqual([
      "rail:chat",
      "rail:intake",
      "rail:workflows",
      "rail:tasks",
      "quiet:vault",
      "quiet:audit",
    ]);
    expect(visibleRail(ALL).map((item) => translate("de", item.labelKey))).toEqual([
      "Chat",
      "Eingang",
      "Workflows",
      "Agenten",
      "Tresor",
      "Audit",
    ]);
    expect(visibleRail(ALL).map((item) => translate("en", item.labelKey))).toEqual([
      "Chat",
      "Inbox",
      "Workflows",
      "Agents",
      "Vault",
      "Audit",
    ]);
  });

  test("settings sit in the header, the moved pages only in Settings and ⌘K", () => {
    const places = Object.fromEntries(NAVIGATION.map((item) => [item.id, item.place]));
    expect(places.settings).toBe("header");
    for (const id of [
      "notes",
      "connectors",
      "knowledge",
      "skills",
      "files",
      "usage",
      "apiAccess",
    ] as const)
      expect(places[id]).toBe("settings");
    expect(NAVIGATION.filter((item) => item.place === "rail")).toHaveLength(4);
  });

  test("every entry keeps a test id, a unique icon and a route", () => {
    const ids = NAVIGATION.map((item) => item.testId);
    expect(new Set(ids).size).toBe(ids.length);
    expect(ids).toContain("nav-settings");
    expect(ids).toContain("nav-workflows");
    const icons = NAVIGATION.map((item) => item.icon);
    expect(new Set(icons).size).toBe(icons.length);
  });

  test("each entry shows only behind its read permission", () => {
    expect(rail(["workflow:read"])).toEqual(["rail:workflows", "quiet:vault"]);
    expect(rail(["conversation:read"])).toEqual(["rail:chat", "quiet:vault"]);
    expect(rail(["intake:read"])).toEqual(["rail:intake", "quiet:vault"]);
    expect(rail(["task:read"])).toEqual(["rail:tasks", "quiet:vault"]);
    expect(rail([])).toEqual(["quiet:vault"]);
    for (const permission of ATTENTION_READ_PERMISSIONS.filter((p) => p !== "intake:read"))
      expect(rail([permission])).not.toContain("rail:intake");
  });

  test("Tresor opens its own page", () => {
    const vault = NAVIGATION.find((item) => item.id === "vault");
    expect(vault?.path).toBe("/vault");
    expect(vault && navigationTarget(vault)).toBe("/vault");
  });
});

describe("home and active entry", () => {
  test("the start page is the chat, or the first entry a role may open", () => {
    expect(homePath(ALL)).toBe("/chat");
    expect(homePath(["workflow:read"])).toBe("/workflows");
    expect(homePath([])).toBe("/vault");
  });

  test("the current page and its nested routes resolve to their own entry", () => {
    expect(navigationItem("/tasks/abc")?.id).toBe("tasks");
    expect(navigationItem("/workflows/abc")?.id).toBe("workflows");
    expect(navigationItem("/chat/new")?.id).toBe("chat");
    expect(navigationItem("/files/abc")?.id).toBe("files");
    expect(navigationItem("/people")).toBeUndefined();
  });

  test("the vault area lights up Tresor, every other area Einstellungen", () => {
    expect(navigationItem("/settings", "?area=vault")?.id).toBe("vault");
    expect(navigationItem("/settings", "?area=ai")?.id).toBe("settings");
    expect(navigationItem("/settings")?.id).toBe("settings");
  });

  test("the gear stays active on every page wrapped in Settings", () => {
    for (const path of [
      "/connectors",
      "/knowledge",
      "/skills",
      "/files",
      "/notes",
      "/usage",
      "/api-access",
      "/settings",
    ])
      expect(settingsActive(navigationItem(path))).toBe(true);
    for (const path of ["/chat", "/workflows", "/vault", "/audit", "/intake", "/tasks"])
      expect(settingsActive(navigationItem(path))).toBe(false);
    expect(settingsActive(undefined)).toBe(false);
  });
});

describe("contracts", () => {
  test("keeps the API contract and permission next to each route", () => {
    const item = navigationItem("/workflows/7d222f5a");
    expect(item?.permission).toBe("workflow:read");
    expect(item?.api).toContain("GET /v1/workflows");
    expect(navigationItem("/intake")?.api).toContain("GET /v1/attention");
    expect(navigationItem("/usage")?.permission).toBe("stats:read");
    expect(navigationItem("/settings")?.permission).toBeNull();
  });

  test("API-Zugang is one entry, shown for any of its sections", () => {
    for (const permission of ["api_key:read", "mcp_oauth_client:read", "connection:read"])
      expect(navigationVisible([permission], "/api-access")).toBe(true);
    expect(navigationVisible(["identity:read"], "/api-access")).toBe(false);
    expect(translate("de", "nav.apiAccess")).toBe("API-Zugang");
  });

  test("Notizen and Einstellungen stay reachable for every signed-in person", () => {
    expect(visibleNavigation([]).map((item) => item.path)).toEqual([
      "/vault",
      "/settings",
      "/notes",
    ]);
  });
});
