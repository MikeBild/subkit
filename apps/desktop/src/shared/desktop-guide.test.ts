import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { type Locale, t } from "./i18n.ts";

describe("desktop guide on refused invitations", () => {
  const guideOf = (locale: Locale) =>
    readFileSync(
      join(import.meta.dir, `../../../engine/src/http/reference/subkit-desktop.${locale}.md`),
      "utf8",
    );
  const rowsWith = (guide: string, text: string) =>
    guide.split("\n").filter((line) => line.startsWith("|") && line.includes(text));

  for (const locale of ["en", "de"] as const) {
    test(`${locale}: the same next step as the app for each refusal`, () => {
      const guide = guideOf(locale);
      for (const [title, body] of [
        ["invite.used", "invite.signInInstead"],
        ["invite.expired", "invite.askNew"],
      ] as const) {
        const rows = rowsWith(guide, t(locale, title));
        expect(rows).toHaveLength(1);
        expect(rows[0]).toContain(t(locale, body));
      }
      expect(rowsWith(guide, t(locale, "invite.signInInstead"))).toHaveLength(1);
    });
  }
});

describe("desktop guide on the tray menu", () => {
  for (const locale of ["en", "de"] as const) {
    test(`${locale}: every tray entry has its row and nothing else is listed`, () => {
      const guide = readFileSync(
        join(import.meta.dir, `../../../engine/src/http/reference/subkit-desktop.${locale}.md`),
        "utf8",
      );
      const table = guide
        .split("\n\n")
        .find((block) => block.includes(`| **${t(locale, "tray.open")}**`));
      const rows =
        table
          ?.split("\n")
          .slice(2)
          .map((line) => line.split("|")[1]?.trim()) ?? [];
      expect(rows).toEqual(
        [
          t(locale, "tray.open"),
          t(locale, "tray.inbox", { count: 3 }),
          t(locale, "tray.quickCapture"),
          t(locale, "menu.reportProblem"),
          t(locale, "tray.pause"),
          t(locale, "menu.settings"),
          t(locale, "tray.quit"),
        ].map((label) => `**${label}**`),
      );
    });
  }
});
