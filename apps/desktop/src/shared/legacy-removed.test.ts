import { describe, expect, test } from "bun:test";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { messageKeys } from "./i18n.ts";
import { TRAY_ACTIONS } from "./tray-model.ts";

const SRC = join(import.meta.dir, "..");
const read = (path: string) => readFileSync(join(SRC, path), "utf8");

function windowSources(directory: string): string[] {
  return readdirSync(join(SRC, directory), { withFileTypes: true }).flatMap((entry) => {
    const path = join(directory, entry.name);
    if (entry.isDirectory()) return windowSources(path);
    return entry.name.endsWith(".tsx") && !/\.(test|stories)\.tsx$/.test(entry.name) ? [path] : [];
  });
}

describe("legacy desktop UI is gone", () => {
  test("the tray offers no live view, launch at login, update or approval entry", () => {
    const actions: readonly string[] = TRAY_ACTIONS;
    for (const removed of ["needsYou", "approval", "launchAtLogin", "update", "liveView"])
      expect(actions).not.toContain(removed);
  });

  test("the retired tray and menu texts are deleted", () => {
    const keys: readonly string[] = messageKeys();
    for (const removed of [
      "tray.needsYou",
      "tray.needsYou.none",
      "tray.approval.payment",
      "tray.approval.sign_in",
      "tray.launchAtLogin",
      "tray.liveView",
      "menu.createSkill",
    ])
      expect(keys).not.toContain(removed);
  });

  test("the app menu no longer creates skills", () => {
    for (const file of ["main/menu.ts", "shared/menu-model.ts", "main/shell-presenter.ts"]) {
      expect(read(file)).not.toContain("createSkill");
      expect(read(file)).not.toContain("/skills/new");
    }
  });

  test("the windows use @ui controls instead of raw ones", () => {
    const raw = ["connect", "shell", "live"]
      .flatMap(windowSources)
      .filter((file) => /<(button|textarea|progress|select)[\s>]/.test(read(file)));
    expect(raw).toEqual([]);
  });

  test("the window stylesheets share one base instead of copying the theme", () => {
    for (const file of ["connect/styles.css", "shell/shell.css", "live/live.css"]) {
      const source = read(file);
      expect(source).toContain('@import "../window.css";');
      expect(source).not.toContain('@import "tailwindcss"');
      expect(source).not.toContain("--color-background:");
      expect(source).not.toContain("@custom-variant");
    }
  });
});
