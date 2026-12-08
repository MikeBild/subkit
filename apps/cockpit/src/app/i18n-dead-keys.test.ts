import { describe, expect, test } from "bun:test";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { CATALOGS } from "@/lib/i18n";

const SRC = join(import.meta.dir, "..");

const OWNED_PREFIXES = [
  "nav.",
  "account.",
  "workspace.",
  "shell.",
  "palette.",
  "dock.",
  "sidePanel.",
  "settings.startLayout.",
  "reviewWorkflow.",
  "chat.liveTest.",
  "chat.activation.",
  "chat.preparation.",
] as const;

const DYNAMIC_PREFIXES = [
  "settings.area.",
  "account.theme.",
  "chat.liveTest.blocked",
  "chat.liveTest.pending",
  "chat.liveTest.running",
  "chat.liveTest.succeeded",
  "chat.liveTest.failed",
  "chat.liveTest.held",
] as const;

function sources(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const file = join(dir, name);
    if (statSync(file).isDirectory())
      return relative(SRC, file) === join("lib", "i18n") ? [] : sources(file);
    return /\.tsx?$/.test(name) && !/\.test\.tsx?$/.test(name) ? [file] : [];
  });
}

const code = sources(SRC)
  .map((file) => readFileSync(file, "utf8"))
  .join("\n");

const quoted = (key: string) =>
  [`"${key}"`, `'${key}'`, `\`${key}\``].some((q) => code.includes(q));

describe("i18n dead keys", () => {
  test("every shell, navigation and account key is still read by the code", () => {
    const owned = Object.keys(CATALOGS.en).filter(
      (key) =>
        OWNED_PREFIXES.some((prefix) => key.startsWith(prefix)) &&
        !DYNAMIC_PREFIXES.some((prefix) => key.startsWith(prefix)),
    );
    expect(owned.length).toBeGreaterThan(0);
    expect(owned.filter((key) => !quoted(key))).toEqual([]);
  });

  test("the removed side panel and start layout keys stay removed in both languages", () => {
    for (const catalog of Object.values(CATALOGS))
      expect(
        Object.keys(catalog).filter(
          (key) => key.startsWith("sidePanel.") || key.startsWith("settings.startLayout."),
        ),
      ).toEqual([]);
  });

  test("retired namespaces and table keys stay removed", () => {
    const retired = [
      "agentPanel.",
      "operational.",
      "usage.budget.",
      "common.attention.",
      "usage.chart.as",
      "platform.load",
      "catalog.columns",
      "common.groupExpand",
      "common.groupCollapse",
    ];
    for (const catalog of Object.values(CATALOGS))
      expect(
        Object.keys(catalog).filter((key) => retired.some((prefix) => key.startsWith(prefix))),
      ).toEqual([]);
  });

  test("both languages carry the same keys", () => {
    expect(Object.keys(CATALOGS.de).sort()).toEqual(Object.keys(CATALOGS.en).sort());
  });
});
