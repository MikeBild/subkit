import { describe, expect, test } from "bun:test";
import { JSDOM } from "jsdom";
import type { ApprovalPortalView } from "../../tools/index.ts";
import type { PageLook } from "./oauth/ui.ts";
import {
  answeredResult,
  type DecisionResult,
  decidedResult,
  decisionResultPage,
  expiredResult,
  problemResult,
} from "./tool-approval-ui.ts";

const view: ApprovalPortalView = {
  approval_id: "approval-handle",
  tenant_id: "tenant",
  tool: "wf_customer-mail",
  workflow_slug: "customer-mail",
  surface: "chat",
  execution_mode: "prod",
  expires_at: new Date("2026-12-10T12:00:00Z"),
  state: "pending",
  preview: {
    would_write: [{ step: "send", method: "POST", url: "https://mail.example.test/v1/send?to=x" }],
  },
};

const OLD_TEXT = [
  "Execution outcome is not established here",
  "Decision and execution are separate",
  "Check the execution history",
  "Das Ausführungsergebnis steht hier nicht fest",
  "Entscheidung und Run sind getrennt",
  "Prüfe den Run-Verlauf",
  "Lauf",
  'class="note"',
  "SubKit · ",
];

const EXPECTED: Record<
  PageLook["locale"],
  Record<string, { title: string; kind: string; sentence?: string; next: string }>
> = {
  de: {
    allowed: {
      title: "Erlaubt",
      kind: "allowed",
      sentence: "POST an https://mail.example.test/v1/send\u00a0– einmal.",
      next: "Der Assistent macht jetzt weiter.",
    },
    allowedQuiet: {
      title: "Erlaubt",
      kind: "allowed",
      next: "Du kannst dieses Fenster schließen.",
    },
    declined: {
      title: "Abgelehnt",
      kind: "declined",
      sentence: "POST an https://mail.example.test/v1/send\u00a0– nicht erlaubt.",
      next: "Du kannst dieses Fenster schließen.",
    },
    expired: {
      title: "Abgelaufen",
      kind: "expired",
      next: "Bitte den Assistenten um einen neuen Link.",
    },
    answered: {
      title: "Schon beantwortet",
      kind: "answered",
      next: "Du kannst dieses Fenster schließen.",
    },
    link: { title: "Link ungültig", kind: "problem", next: "Es wurde nichts entschieden." },
    sign: {
      title: "Zum Entscheiden anmelden",
      kind: "problem",
      next: "Es wurde nichts entschieden.",
    },
    check: { title: "Nicht übermittelt", kind: "problem", next: "Es wurde nichts entschieden." },
    refused: { title: "Nicht möglich", kind: "problem", next: "Es wurde nichts geändert." },
  },
  en: {
    allowed: {
      title: "Allowed",
      kind: "allowed",
      sentence: "POST to https://mail.example.test/v1/send, once.",
      next: "The assistant continues now.",
    },
    allowedQuiet: { title: "Allowed", kind: "allowed", next: "You can close this window." },
    declined: {
      title: "Declined",
      kind: "declined",
      sentence: "POST to https://mail.example.test/v1/send, not allowed.",
      next: "You can close this window.",
    },
    expired: { title: "Expired", kind: "expired", next: "Ask the assistant for a new link." },
    answered: { title: "Already answered", kind: "answered", next: "You can close this window." },
    link: { title: "Link not valid", kind: "problem", next: "Nothing was decided." },
    sign: { title: "Sign in to decide", kind: "problem", next: "Nothing was decided." },
    check: { title: "Not sent", kind: "problem", next: "Nothing was decided." },
    refused: { title: "Not possible", kind: "problem", next: "Nothing was changed." },
  },
};

function variants(look: PageLook): Record<string, DecisionResult> {
  return {
    allowed: decidedResult(view, look, "approve", { resumed: true, conversationId: "conv-1" }),
    allowedQuiet: decidedResult(view, look, "approve", { resumed: false }),
    declined: decidedResult(view, look, "decline", { resumed: true, conversationId: "conv-1" }),
    expired: expiredResult(look),
    answered: answeredResult({ ...view, state: "consumed", execution_id: "run-1" }, look, "conv-1"),
    link: problemResult(look, "link"),
    sign: problemResult(look, "sign"),
    check: problemResult(look, "check"),
    refused: problemResult(look, {
      sentence:
        look.locale === "de"
          ? "Nur die Person, die das angefragt hat, kann das entscheiden."
          : "Only the person who asked for this can decide this.",
    }),
  };
}

function words(text: string): number {
  return text.split(/\s+/).filter((word) => /\p{L}|\p{N}/u.test(word)).length;
}

for (const locale of ["de", "en"] as const) {
  describe(`${locale} decision result pages`, () => {
    const look: PageLook = { locale, scheme: null };
    for (const [name, result] of Object.entries(variants(look))) {
      test(`${name} shows an icon, a short title, one sentence and what happens next`, () => {
        const expected = EXPECTED[locale][name];
        if (!expected) throw new Error(`no expectation for ${name}`);
        const { html } = decisionResultPage(look, result);
        const document = new JSDOM(html).window.document;
        const root = document.querySelector('[data-testid="decision-result"]');
        expect(root?.getAttribute("data-result-kind")).toBe(expected.kind);
        expect(root?.querySelector(".result-icon svg")).not.toBeNull();
        expect(document.querySelectorAll("h1")).toHaveLength(1);
        expect(document.querySelector("h1")?.textContent).toBe(expected.title);
        const sentence = document.querySelector('[data-testid="decision-sentence"]')?.textContent;
        expect(sentence).toBeTruthy();
        expect(words(sentence ?? "")).toBeLessThanOrEqual(15);
        if (expected.sentence) expect(sentence).toBe(expected.sentence);
        expect(document.querySelector('[data-testid="decision-next"]')?.textContent).toBe(
          expected.next,
        );
        expect(document.querySelector('[data-sk-slot="auth-meta"] span')?.textContent).toBe(
          "SubKit",
        );
        for (const old of OLD_TEXT) expect(html).not.toContain(old);
        expect(html).not.toContain("<form");
      });
    }

    test("goes back to the chat when the conversation is known, otherwise to the Cockpit", () => {
      const toChat = decisionResultPage(look, variants(look).allowed ?? expiredResult(look)).html;
      expect(toChat).toContain('href="/cockpit/chat/conv-1"');
      expect(toChat).toContain(locale === "de" ? ">Zum Chat</a>" : ">Back to chat</a>");
      expect(toChat).not.toContain('href="/cockpit"');
      const toCockpit = decisionResultPage(look, expiredResult(look)).html;
      expect(toCockpit).toContain('href="/cockpit"');
      expect(toCockpit).not.toContain("/cockpit/chat/");
    });

    test("offers the run only as a small secondary link when one exists", () => {
      const answered = decisionResultPage(look, variants(look).answered ?? expiredResult(look));
      expect(answered.html).toContain(
        `<a class="link" href="/cockpit/runs/run-1" data-testid="decision-run-link">${locale === "de" ? "Run ansehen" : "View run"}</a>`,
      );
      expect(decisionResultPage(look, expiredResult(look)).html).not.toContain("decision-run-link");
    });

    test("names the workflow when the request has no prepared target", () => {
      const plain = decidedResult({ ...view, preview: null }, look, "approve", { resumed: false });
      expect(plain.sentence).toBe(
        locale === "de"
          ? "wf_customer-mail ausführen\u00a0– einmal."
          : "Run wf_customer-mail, once.",
      );
    });
  });
}
