import { describe, expect, test } from "bun:test";
import { filterSuggestion } from "./suggest-next-filter.ts";

describe("filterSuggestion", () => {
  test("passes a typical action suggestion", () => {
    expect(filterSuggestion("commit and push it")).toBeNull();
    expect(filterSuggestion("run the tests")).toBeNull();
  });

  test("passes a slash command of any length", () => {
    expect(filterSuggestion("/skill release-notes draft")).toBeNull();
    expect(filterSuggestion("/save")).toBeNull();
  });

  test("passes whitelisted single words", () => {
    for (const w of ["yes", "no", "commit", "push", "ok"]) {
      expect(filterSuggestion(w)).toBeNull();
    }
  });

  test("passes German short answers", () => {
    for (const w of ["ja", "Nein", "weiter", "okay", "passt"]) {
      expect(filterSuggestion(w)).toBeNull();
    }
  });

  test("rejects suggestions carrying an identifier, a marker or a slug", () => {
    expect(filterSuggestion("approve job run in 3bb3420d-af6a-4953-b221-924e5805691d")).toBe(
      "has_identifier",
    );
    expect(filterSuggestion("open [conv:926d87ab-74cb-4473-acb1-c3b4d28ff42b] again")).toBe(
      "has_identifier",
    );
    expect(filterSuggestion("approve the task_run_approval")).toBe("has_identifier");
    expect(filterSuggestion("run monthly-sales-report now")).toBe("has_identifier");
  });

  test("a single hyphen is a word, not a slug", () => {
    expect(filterSuggestion("plan the follow-up call")).toBeNull();
  });

  test("rejects empty / whitespace-only input", () => {
    expect(filterSuggestion("")).toBe("empty");
    expect(filterSuggestion("   ")).toBe("empty");
    expect(filterSuggestion(null)).toBe("empty");
    expect(filterSuggestion(undefined)).toBe("empty");
  });

  test("rejects literal 'done'", () => {
    expect(filterSuggestion("done")).toBe("done");
    expect(filterSuggestion("Done")).toBe("done");
  });

  test("rejects meta-text", () => {
    expect(filterSuggestion("Nothing found.")).toBe("meta_text");
    expect(filterSuggestion("no suggestion")).toBe("meta_text");
    expect(filterSuggestion("nothing to suggest right now")).toBe("meta_text");
    expect(filterSuggestion("silence")).toBe("meta_text");
    expect(filterSuggestion("staying silent")).toBe("meta_text");
  });

  test("rejects wrapped meta-reasoning", () => {
    expect(filterSuggestion("(silence — nothing obvious)")).toBe("meta_wrapped");
    expect(filterSuggestion("[no suggestion]")).toBe("meta_wrapped");
  });

  test("rejects provider error strings", () => {
    expect(filterSuggestion("API error: rate limit")).toBe("error_message");
    expect(filterSuggestion("Prompt is too long")).toBe("error_message");
  });

  test("rejects labelled output", () => {
    expect(filterSuggestion("Suggestion: run the tests")).toBe("prefixed_label");
    expect(filterSuggestion("Action: deploy")).toBe("prefixed_label");
  });

  test("rejects too-few non-whitelisted single words", () => {
    expect(filterSuggestion("foo")).toBe("too_few_words");
    expect(filterSuggestion("hmm")).toBe("too_few_words");
  });

  test("rejects too-many words", () => {
    expect(
      filterSuggestion("one two three four five six seven eight nine ten eleven twelve thirteen"),
    ).toBe("too_many_words");
  });

  test("rejects suggestions ≥100 chars (multi-word, under 12)", () => {
    const s =
      "twentycharsofletters twentycharsofletters twentycharsofletters twentycharsofletters twentycharsofletters";
    expect(s.length).toBeGreaterThanOrEqual(100);
    expect(filterSuggestion(s)).toBe("too_long");
  });

  test("rejects multiple sentences", () => {
    expect(filterSuggestion("Run the tests. Then push.")).toBe("multiple_sentences");
  });

  test("rejects formatted output", () => {
    expect(filterSuggestion("run **the** tests")).toBe("has_formatting");
    expect(filterSuggestion("line one\nline two")).toBe("has_formatting");
    expect(filterSuggestion("* bullet")).toBe("has_formatting");
  });

  test("rejects evaluative phrasing (rule fires after too_few_words)", () => {
    expect(filterSuggestion("looks good")).toBe("evaluative");
    expect(filterSuggestion("thanks for that")).toBe("evaluative");
    expect(filterSuggestion("that works for me")).toBe("evaluative");
  });

  test("rejects claude-voice openers", () => {
    expect(filterSuggestion("Let me commit it")).toBe("claude_voice");
    expect(filterSuggestion("I'll push it")).toBe("claude_voice");
    expect(filterSuggestion("Here's what I think")).toBe("claude_voice");
    expect(filterSuggestion("You should commit")).toBe("claude_voice");
  });

  test("rejects enumerate-a-resource suggestions for non-existent catalogs", () => {
    expect(filterSuggestion("list my agents")).toBe("unknown_catalog");
    expect(filterSuggestion("show my pipelines")).toBe("unknown_catalog");
    expect(filterSuggestion("list all bots")).toBe("unknown_catalog");
  });

  test("passes enumerate-a-resource suggestions for real catalogs", () => {
    expect(filterSuggestion("list my workflows")).toBeNull();
    expect(filterSuggestion("show my connectors")).toBeNull();
    expect(filterSuggestion("list my knowledge sources")).toBeNull();
    expect(filterSuggestion("show all skills")).toBeNull();
    expect(filterSuggestion("list the recent executions")).toBeNull();
  });

  test("does not over-filter free-form suggestions that start with a list verb", () => {
    expect(filterSuggestion("show me the diff")).toBeNull();
    expect(filterSuggestion("list of changes")).toBeNull();
  });

  test("drops suggestions to store or note a secret, in German and English", () => {
    for (const s of [
      "Notiere alternative Zugangsdaten",
      "Speichere das Passwort",
      "Merk dir das Kennwort",
      "Schreib die Zugangsdaten auf",
      "Halte den API-Key fest",
      "Save the API key",
      "Store my password in notes",
      "Write down the credentials",
      "Remember the access token",
      "Keep the client secret",
    ]) {
      expect(filterSuggestion(s)).toBe("secret_storage");
    }
  });

  test("drops a suggestion that carries a literal secret", () => {
    expect(filterSuggestion("use ghp_abcdefghijklmnopqrstuvwxyz0123456789 now")).toBe(
      "secret_storage",
    );
  });

  test("keeps legitimate suggestions that only mention credentials", () => {
    for (const s of [
      "Passwort \u00e4ndern",
      "Set up the Gmail connector",
      "list my credentials",
      "rotate the API key",
      "save the workflow",
      "Notiere die Schritte f\u00fcr morgen",
    ]) {
      expect(filterSuggestion(s)).toBeNull();
    }
  });

  test("rejects the assistant's own voice in German", () => {
    for (const s of [
      "Ich suche nach Angeboten",
      "Ich habe drei Angebote gefunden",
      "Soll ich weitersuchen",
      "M\u00f6chtest du mehr sehen",
      "Hier ist das Angebot",
      "Lass mich kurz nachsehen",
    ])
      expect(filterSuggestion(s)).toBe("claude_voice");
  });

  test("keeps what a person would write in German", () => {
    for (const s of [
      "Vergleiche die drei Angebote",
      "Ich brauche die Rechnung als PDF",
      "Zeig mir nur Angebote unter 50 Euro",
      "Hierzu einen Bericht schreiben",
    ])
      expect(filterSuggestion(s)).toBeNull();
  });

  test("rejects a sentence the assistant just said", () => {
    const answer = "Fertig. Der Workflow l\u00e4uft jetzt jeden Montag um acht.";
    expect(filterSuggestion("der Workflow l\u00e4uft jetzt jeden Montag", answer)).toBe(
      "repeats_answer",
    );
    expect(filterSuggestion("jeden Montag", answer)).toBeNull();
    expect(filterSuggestion("starte den Workflow jetzt einmal", answer)).toBeNull();
  });
});
