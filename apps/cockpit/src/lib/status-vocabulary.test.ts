import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { fromTaskRun, STATUS_STATES, STATUS_WORDS } from "@ui/lib/status-vocabulary";
import { stateTone, waitingParty } from "@/features/tasks";
import { CATALOGS, type TranslationKey, translate } from "@/lib/i18n";
import { statusLabel } from "@/lib/status-label";
import { statusTone } from "@/lib/status-tone";

/**
 * R9 – Status: one vocabulary, one status per region, rail instead of sentences.
 * These tests pin the vocabulary to the catalogs; the component tests of the rail, the run
 * detail, the chat line and the top bar pin the one-status-per-region part.
 */

const DRIFT = [
  "Wird ausgeführt",
  "In Bearbeitung",
  "Wartet auf Eingabe",
  "MCP-Task",
  "Wortlaut der Engine",
  "Angabe oder Entscheidung nötig",
  "Wartet auf deine Entscheidung",
  "Wartet auf eine Freigabe",
  "Waiting for MCP task",
  "Wording from the engine",
  "Awaiting your decision",
  "Awaiting input",
  "Input or decision needed",
];

const ROOT = resolve(import.meta.dir, "../../../..");
const OTHER_CATALOGS = [
  "apps/desktop/src/shared/i18n.ts",
  "packages/ui/src/i18n/de.ts",
  "packages/ui/src/i18n/en.ts",
];

describe("R9: one status vocabulary", () => {
  test("every state has its word under status.v.* in both languages", () => {
    for (const state of STATUS_STATES) {
      const key = `status.v.${state}` as TranslationKey;
      expect(CATALOGS.de[key]).toBe(STATUS_WORDS.de[state]);
      expect(CATALOGS.en[key]).toBe(STATUS_WORDS.en[state]);
    }
  });

  test("no old word for running or waiting is left in any catalog", () => {
    for (const locale of ["de", "en"] as const)
      for (const [key, value] of Object.entries(CATALOGS[locale]))
        for (const word of DRIFT) expect(`${key}: ${value}`).not.toContain(word);
    for (const file of OTHER_CATALOGS) {
      const source = readFileSync(resolve(ROOT, file), "utf8");
      for (const word of DRIFT) expect(`${file}: ${source.includes(word)}`).toBe(`${file}: false`);
    }
  });

  test("run statuses read with the vocabulary words", () => {
    const de = (key: TranslationKey) => translate("de", key);
    const table: Record<string, string> = {
      queued: STATUS_WORDS.de.preparing,
      running: STATUS_WORDS.de.running,
      awaiting_input: STATUS_WORDS.de.you,
      result_ready: STATUS_WORDS.de.you,
      waiting_for_device: STATUS_WORDS.de.service,
      waiting_for_mcp_task: STATUS_WORDS.de.service,
      waiting_budget: STATUS_WORDS.de.service,
      succeeded: STATUS_WORDS.de.done,
      failed: STATUS_WORDS.de.failed,
      timed_out: STATUS_WORDS.de.failed,
      aborted: STATUS_WORDS.de.stopped,
      cancelled: STATUS_WORDS.de.stopped,
    };
    for (const [status, word] of Object.entries(table)) expect(statusLabel(de, status)).toBe(word);
  });

  test("the chat outcome and the playbook use the same words", () => {
    expect(translate("de", "chat.outcome.in_progress")).toBe(STATUS_WORDS.de.running);
    expect(translate("de", "chat.outcome.awaiting_you")).toBe(STATUS_WORDS.de.you);
    expect(translate("de", "chat.playbook.status.inProgress")).toBe(STATUS_WORDS.de.running);
    expect(translate("de", "chat.playbook.status.waiting")).toBe(STATUS_WORDS.de.you);
    expect(translate("en", "chat.playbook.status.waiting")).toBe(STATUS_WORDS.en.you);
  });

  test("running reads as information and a stop as neutral, not as a warning or an error", () => {
    for (const status of ["running", "queued", "pending"]) expect(statusTone(status)).toBe("info");
    for (const status of ["aborted", "cancelled"]) expect(statusTone(status)).toBe("neutral");
  });

  test("a ready result waits for you everywhere", () => {
    expect(fromTaskRun("result_ready")).toBe("you");
    expect(waitingParty({ state: "result_ready" })).toBe("you");
    expect(statusTone("result_ready")).toBe("accent");
    expect(stateTone("result_ready")).toBe("accent");
  });
});
