import { describe, expect, test } from "bun:test";
import {
  SETTINGS_NAV_GROUPS,
  SETTINGS_NAV_IDS,
  settingsNavHref,
  visibleSettingsNav,
} from "./settings-nav";

describe("settings navigation", () => {
  test("the groups list every item once, in the dummy's order", () => {
    expect(SETTINGS_NAV_GROUPS.flatMap((group) => group.items)).toEqual([...SETTINGS_NAV_IDS]);
    expect(SETTINGS_NAV_GROUPS.map((group) => group.id)).toEqual([
      "connections",
      "you",
      "knowledge",
      "team",
      "workspace",
      "developers",
      "help",
    ]);
  });

  test("moved pages keep their own address, areas open in settings", () => {
    expect(settingsNavHref("connectors")).toBe("/connectors");
    expect(settingsNavHref("library")).toBe("/knowledge");
    expect(settingsNavHref("api")).toBe("/api-access");
    expect(settingsNavHref("channels")).toBe("/settings?area=channels");
    expect(settingsNavHref("privacy")).toBe("/settings?area=privacy");
  });

  test("a page shows only with its right, an empty group disappears", () => {
    const member = visibleSettingsNav({ permissions: [], origin: "self_service", isOwner: false });
    const items = member.flatMap((group) => group.items);
    expect(items).toContain("notes");
    expect(items).not.toContain("connectors");
    expect(items).not.toContain("api");
    expect(member.map((group) => group.id)).not.toContain("developers");
  });
});
