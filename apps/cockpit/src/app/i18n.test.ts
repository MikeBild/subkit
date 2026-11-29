import { describe, expect, test } from "bun:test";
import { readdirSync, readFileSync } from "node:fs";
import { CATALOGS, type TranslationKey, translate } from "@/lib/i18n";
import {
  createLocaleStore,
  LOCALE_STORAGE_KEY,
  type LocaleEnvironment,
  resolveLocale,
} from "@/lib/locale-store";
import { statusLabel } from "@/lib/status-label";

function environment(stored: string | null, languages: string[]) {
  const storage = new Map<string, string>();
  if (stored) storage.set(LOCALE_STORAGE_KEY, stored);
  const applied: string[] = [];
  const shared: (string | null)[] = [];
  const env: LocaleEnvironment = {
    read: (key) => storage.get(key) ?? null,
    write: (key, value) => storage.set(key, value),
    remove: (key) => storage.delete(key),
    languages: () => languages,
    apply: (locale) => applied.push(locale),
    share: (locale) => shared.push(locale),
  };
  return { env, storage, applied, shared };
}

describe("cockpit i18n", () => {
  test("rejects duplicate source keys before object evaluation can hide them", () => {
    const folder = new URL("../lib/i18n/", import.meta.url);
    const sources = readdirSync(folder)
      .filter((file) => file.endsWith(".ts"))
      .map((file) => readFileSync(new URL(file, folder), "utf8"))
      .filter((source) => /^export const \w+En = \{$/m.test(source));
    expect(sources.length).toBeGreaterThan(0);
    for (const [name, start, end] of [
      ["EN", /^export const \w+En = \{$/m, /^\} as const;$/m],
      ["DE", /^export const \w+De: Record<keyof typeof \w+En, string> = \{$/m, /^\};$/m],
    ] as const) {
      const keys = sources.flatMap((source) => {
        const from = source.search(start);
        expect(from, `${name} block is missing`).toBeGreaterThanOrEqual(0);
        const rest = source.slice(from);
        const block = rest.slice(0, rest.search(end));
        return [...block.matchAll(/^\s+"([^"]+)":/gm)].map((match) => match[1]);
      });
      expect(keys.length, `${name} keys`).toBe(Object.keys(CATALOGS.en).length);
      const duplicates = keys.filter((key, index) => keys.indexOf(key) !== index);
      expect(duplicates, `${name} contains duplicate keys`).toEqual([]);
    }
  });

  test("keeps English and German catalogs complete", () => {
    const english = Object.keys(CATALOGS.en).sort();
    expect(Object.keys(CATALOGS.de).sort()).toEqual(english);
    for (const key of english as TranslationKey[]) {
      expect(translate("en", key)).not.toBe(key);
      expect(translate("de", key)).not.toBe(key);
      const placeholders = (value: string) =>
        [...value.matchAll(/\{([^}]+)\}/g)].map((match) => match[1]).sort();
      expect(placeholders(CATALOGS.de[key])).toEqual(placeholders(CATALOGS.en[key]));
    }
  });

  test("detects German and otherwise falls back to English", () => {
    expect(resolveLocale(["de-DE", "en-US"])).toBe("de");
    expect(resolveLocale(["fr-FR"])).toBe("en");
  });

  test("localizes known statuses and safely labels future values", () => {
    expect(statusLabel((key) => translate("de", key), "awaiting_input")).toBe("Wartet auf Eingabe");
    expect(statusLabel((key) => translate("en", key), "future_state")).toBe("Unknown");
  });

  test("gives every status the engine can persist a word of its own", () => {
    const persisted = [
      "queued",
      "running",
      "succeeded",
      "failed",
      "aborted",
      "timed_out",
      "active",
      "awaiting_input",
      "committed",
      "abandoned",
      "proposed",
      "applied",
      "rejected",
      "superseded",
      "inapplicable",
      "approved",
      "draft",
      "archived",
      "enabled",
      "disabled",
      "ok",
      "degraded",
      "needs_update",
      "needs_reauth",
      "needs_attention",
      "inactive",
      "processing",
      "error",
      "pending",
      "uploading",
      "scanning",
      "ready",
      "expired",
      "debug",
      "info",
      "warn",
      "critical",
      "clean",
      "infected",
      "noop",
      "timeout",
    ];
    for (const status of persisted) {
      for (const locale of ["en", "de"] as const) {
        const label = statusLabel((key) => translate(locale, key), status);
        expect(label).not.toBe(translate(locale, "status.unknown"));
      }
    }
  });

  test("localizes every built-in role exposed by administration", () => {
    for (const key of [
      "role.admin",
      "role.member",
      "role.enduser",
      "role.metricsScraper",
      "role.portalTokenUser",
      "access.roleDescription.admin",
      "access.roleDescription.member",
      "access.roleDescription.enduser",
      "access.roleDescription.metricsScraper",
      "access.roleDescription.portalTokenUser",
    ] as const) {
      expect(translate("en", key)).not.toBe("Unknown");
      expect(translate("de", key)).not.toBe("Unbekannt");
    }
  });

  test("the repair-rate tooltip names every status the engine counts as decided", () => {
    expect(translate("en", "operational.metric.repairs.tooltip")).toContain("superseded");
    expect(translate("de", "operational.metric.repairs.tooltip")).toContain("überholte");
  });

  test("an undetermined health state or value is not called Unbekannt (§2)", () => {
    for (const key of ["operational.health.unknown", "operational.value.unknown"] as const) {
      expect(translate("en", key)).not.toBe("Unknown");
      expect(translate("de", key)).not.toBe("Unbekannt");
    }
  });

  test("supports automatic detection and persistent manual selection", () => {
    const fake = environment(null, ["de-DE"]);
    const store = createLocaleStore(fake.env);
    expect(store.snapshot()).toEqual({ preference: "auto", locale: "de" });
    store.set("en");
    expect(fake.storage.get(LOCALE_STORAGE_KEY)).toBe("en");
    expect(store.snapshot()).toEqual({ preference: "en", locale: "en" });
    store.set("auto");
    expect(fake.storage.has(LOCALE_STORAGE_KEY)).toBe(false);
    expect(store.snapshot()).toEqual({ preference: "auto", locale: "de" });
  });

  test("tells engine pages a chosen language on boot and on change, and forgets it only on request", () => {
    const fake = environment("de", ["en-US"]);
    const store = createLocaleStore(fake.env);
    store.set("en");
    store.set("auto");
    expect(fake.shared).toEqual(["de", "en", null]);
  });

  test("loading in automatic mode leaves the language a portal remembered alone", () => {
    const automatic = environment(null, ["de-DE"]);
    const store = createLocaleStore(automatic.env);
    expect(automatic.shared).toEqual([]);
    store.set("auto");
    expect(automatic.shared).toEqual([null]);
  });

  test("invalid stored preferences safely return to automatic mode", () => {
    const fake = environment("klingon", ["de"]);
    expect(createLocaleStore(fake.env).snapshot()).toEqual({ preference: "auto", locale: "de" });
  });

  test("rights on single records are Zugriffe everywhere, and named where they live", () => {
    const german = Object.entries(CATALOGS.de).filter(([, text]) => /Zuweisung/.test(text));
    expect(german.map(([key]) => key)).toEqual([]);
    const note = Object.entries(CATALOGS.en).filter(([, text]) => /Access → Grants/.test(text));
    expect(note.map(([key]) => key)).toEqual([]);
    expect(CATALOGS.de["access.grants"]).toBe("Zugriffe");
    expect(CATALOGS.de["access.revokeGrant"]).toBe("Zugriff entziehen");
  });
});
