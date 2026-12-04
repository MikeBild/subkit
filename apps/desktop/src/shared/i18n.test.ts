import { describe, expect, test } from "bun:test";
import {
  clockLabel,
  dictionary,
  fill,
  type MessageKey,
  messageKeys,
  resolveLocale,
  t,
} from "./i18n.ts";

const placeholders = (text: string) => (text.match(/\{\w+\}/g) ?? []).sort();

// These lists may only shrink. Each test also fails when an entry no longer needs its exception.

// Short labels that mean the same thing on different screens. A sentence never belongs here:
// a repeated sentence becomes one key that both places use.
const SAME_GERMAN_VALUE_ALLOWED = [
  "SubKit",
  "SubKit öffnen",
  "Server",
  "Fehler melden",
  "App-Version",
  "Abbrechen",
  "Schließen",
  "Später",
  "Zurück",
  "Wird geprüft …",
  "Verbunden",
  "Server nicht erreichbar",
  "Adresse",
  "Sitzung abgelaufen",
  "Neu anmelden",
  "Arbeitsbereich",
  "Öffnen",
  "Anmelden",
  "Entfernen",
  "„{name}“ entfernen?",
  "Fehlt",
  "Fertig",
  "Einstellungen",
  "Lesen",
  "Nur auf diesem Mac",
  "Läuft",
  "Gestoppt",
  "Offline",
  "In den Eingang",
  "Wartet auf dich",
  "Nicht ausgeführt",
];

// Technical words that stay out of the visible text. Keys listed here may use one only
// because they are shown behind a details or diagnostics toggle.
const LAYER_ONE_BANNED = /\b(?:Origin|Port|Bundle|Trace-ID|Workspace|Engine)\b/;
const BANNED_WORD_ALLOWED: MessageKey[] = [];

const MAX_GERMAN_LENGTH = 160;
const LONG_GERMAN_ALLOWED: MessageKey[] = [];

describe("i18n", () => {
  test("no two keys share a German value unless the label is allow-listed", () => {
    const de = dictionary("de");
    const keysByValue = new Map<string, string[]>();
    for (const key of messageKeys()) {
      keysByValue.set(de[key], [...(keysByValue.get(de[key]) ?? []), key]);
    }
    const repeated = [...keysByValue]
      .filter(([, keys]) => keys.length > 1)
      .map(([value]) => value)
      .sort();
    expect(repeated).toEqual([...SAME_GERMAN_VALUE_ALLOWED].sort());
  });

  test("German text names effects instead of technical terms", () => {
    const de = dictionary("de");
    const offenders = messageKeys().filter((key) => LAYER_ONE_BANNED.test(de[key]));
    expect(offenders).toEqual(BANNED_WORD_ALLOWED);
  });

  test("German text stays short", () => {
    const de = dictionary("de");
    const long = messageKeys().filter((key) => de[key].length > MAX_GERMAN_LENGTH);
    expect(long).toEqual(LONG_GERMAN_ALLOWED);
  });

  test("one wording for an unchanged state and one imperative form per verb", () => {
    for (const text of Object.values(dictionary("de"))) {
      expect(text).not.toContain("Geändert wurde nichts");
      expect(text).not.toMatch(/\b(?:[Kk]opier|Prüf|Installier|Beschreib|Nenn) /);
    }
  });

  test("German keeps the product terms Connector and Run in English", () => {
    const de = dictionary("de");
    const offenders = messageKeys().filter((key) =>
      /Konnektor|\bLauf(?:s|es)?\b|\bLäufe|(?:Probe|Einzel|Test)l(?:a|ä)uf/.test(de[key]),
    );
    expect(offenders).toEqual([]);
  });

  test("has German and English text with the same placeholders for every key", () => {
    const de = dictionary("de");
    const en = dictionary("en");
    for (const key of messageKeys()) {
      expect(de[key].trim().length).toBeGreaterThan(0);
      expect(en[key].trim().length).toBeGreaterThan(0);
      expect(placeholders(de[key])).toEqual(placeholders(en[key]));
    }
  });

  test("addresses the reader informally in German and uses typographic quotes", () => {
    for (const text of Object.values(dictionary("de"))) {
      expect(text).not.toMatch(/\b(Sie|Ihre?[mnrs]?)\b/);
      expect(text).not.toContain('"');
      expect(text).not.toContain("...");
      expect(text).not.toContain("!");
    }
  });

  test("uses curly quotes and no exclamation marks in English", () => {
    for (const text of Object.values(dictionary("en"))) {
      expect(text).not.toContain('"');
      expect(text).not.toContain("'");
      expect(text).not.toContain("!");
    }
  });

  test("fills placeholders and keeps unknown ones", () => {
    expect(t("de", "tray.needsYou", { count: 3 })).toBe("Braucht dich (3)");
    expect(t("en", "tray.needsYou", { count: 3 })).toBe("Needs you (3)");
    expect(t("en", "tray.needsYou")).toBe("Needs you ({count})");
  });

  test("follows the system language unless a language is set", () => {
    expect(resolveLocale("system", "de-DE")).toBe("de");
    expect(resolveLocale("system", "fr-FR")).toBe("en");
    expect(resolveLocale("en", "de-DE")).toBe("en");
  });

  test("fills shell and live placeholders from the one dictionary", () => {
    expect(t("de", "drop.lead.many", { count: 3 })).toBe("3 Dateien sind angekommen.");
    expect(t("en", "quick.keys", { mod: "⌘" })).toBe("⌘ ↩ sends · Esc closes");
    expect(t("en", "live.using", { name: "Mail" })).toBe("SubKit is using “Mail”");
    expect(fill("{a} {b}", { a: 1 })).toBe("1 {b}");
  });

  test("formats the clock per language", () => {
    const at = new Date(2026, 10, 21, 15, 5);
    expect(clockLabel("de", at)).toBe("15:05");
    expect(clockLabel("en", at)).toBe("03:05 PM");
  });
});
