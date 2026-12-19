import { afterAll, beforeAll, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { type Browser, chromium } from "playwright";

const { FEEDBACK, REASON, awaitFeedback, cockpitVerdict, markSeenToasts, observeFeedback } =
  await import(new URL("../exploratory/connector-oauth/cases.mjs", import.meta.url).href);
const journey = readFileSync(
  new URL("../exploratory/connector-oauth/journey.mjs", import.meta.url),
  "utf8",
);

const id = "a0134fa5-0c2c-4983-9231-4e8b1d92392e";
const state = (present: boolean) => ({
  health: "ok",
  needs_reauth: false,
  credential_mode: present ? "oauth2" : null,
  credential_present: present,
});
const evidence = {
  Allow: {
    signals: [{ outcome: "succeeded", reason: null, attention_id: `connector:${id}` }],
    exchanges: 1,
    untouched: true,
  },
  Deny: {
    signals: [{ outcome: "failed", reason: REASON, attention_id: `connector:${id}` }],
    exchanges: 0,
    untouched: true,
  },
};
const sonner = (title: string, description: string | null, hide: "" | "toast" | "description") =>
  `<li data-sonner-toast data-type="x"${hide === "toast" ? " hidden" : ""}><div data-content>` +
  `<div data-title>${title}</div>` +
  (description === null
    ? ""
    : `<div data-description${hide === "description" ? ' style="visibility:hidden"' : ""}>${description}</div>`) +
  "</div></li>";

let browser: Browser;
beforeAll(async () => {
  browser = await chromium.launch({ args: ["--no-sandbox"] });
});
afterAll(async () => {
  await browser?.close();
});

test("bug #1469: the journey observes the open list through the shared feedback helpers", () => {
  expect(journey).toContain("await markSeenToasts(observer.page)");
  expect(journey).toContain("awaitFeedback(observer.page, decision)");
  expect(journey).toContain(
    "observeFeedback(decision, row.observer_feedback, row.observer_observed)",
  );
});

const allowSuccess = sonner(FEEDBACK.Allow, null, "");
for (const fixture of [
  {
    name: "a fresh visible Allow toast",
    decision: "Allow",
    stale: "",
    fresh: allowSuccess,
    verdict: "passed",
  },
  {
    name: "a fresh Allow toast next to a stale one",
    decision: "Allow",
    stale: allowSuccess,
    fresh: allowSuccess,
    verdict: "passed",
  },
  {
    name: "only a stale Allow toast",
    decision: "Allow",
    stale: allowSuccess,
    fresh: "",
    verdict: "failed",
  },
  {
    name: "a hidden matching Allow toast",
    decision: "Allow",
    stale: "",
    fresh: sonner(FEEDBACK.Allow, null, "toast"),
    verdict: "failed",
  },
  {
    name: "a hidden bare node with the Allow text",
    decision: "Allow",
    stale: "",
    fresh: `<div data-sonner-toast hidden>${FEEDBACK.Allow}</div>`,
    verdict: "failed",
  },
  {
    name: "two fresh Allow toasts",
    decision: "Allow",
    stale: "",
    fresh: allowSuccess + allowSuccess,
    verdict: "failed",
  },
  {
    name: "a fresh Deny toast with provider_error",
    decision: "Deny",
    stale: "",
    fresh: sonner(FEEDBACK.Deny, REASON, ""),
    verdict: "passed",
  },
  {
    name: "a Deny toast with provider_error_extra",
    decision: "Deny",
    stale: "",
    fresh: sonner(FEEDBACK.Deny, "provider_error_extra", ""),
    verdict: "failed",
  },
  {
    name: "a Deny toast with two visible provider_error descriptions",
    decision: "Deny",
    stale: "",
    fresh:
      `<li data-sonner-toast><div data-title>${FEEDBACK.Deny}</div>` +
      `<div data-description>${REASON}</div><div data-description>${REASON}</div></li>`,
    verdict: "failed",
  },
  {
    name: "a Deny toast with provider_error repeated outside its description",
    decision: "Deny",
    stale: "",
    fresh:
      `<li data-sonner-toast><div data-title>${FEEDBACK.Deny}</div>` +
      `<div data-description>${REASON}</div><span>${REASON}</span></li>`,
    verdict: "failed",
  },
  {
    name: "a Deny toast with one visible and one hidden provider_error",
    decision: "Deny",
    stale: "",
    fresh:
      `<li data-sonner-toast><div data-title>${FEEDBACK.Deny}</div>` +
      `<div data-description>${REASON}</div><div data-description hidden>${REASON}</div></li>`,
    verdict: "passed",
  },
  {
    name: "a Deny toast whose provider_error is hidden",
    decision: "Deny",
    stale: "",
    fresh: sonner(FEEDBACK.Deny, REASON, "description"),
    verdict: "failed",
  },
  {
    name: "a hidden Deny toast with provider_error",
    decision: "Deny",
    stale: "",
    fresh: sonner(FEEDBACK.Deny, REASON, "toast"),
    verdict: "failed",
  },
]) {
  for (const width of [375, 1280]) {
    test(`bug #1469: at ${width} px the open list classifies ${fixture.name} as ${fixture.verdict}`, async () => {
      const page = await browser.newPage({ viewport: { width, height: 800 } });
      try {
        await page.setContent(
          `<section aria-label="Notifications"><ol data-sonner-toaster>${fixture.stale}</ol></section>`,
        );
        await markSeenToasts(page);
        const pending = awaitFeedback(page, fixture.decision, 1500);
        await page.evaluate((html) => {
          setTimeout(
            () => document.querySelector("ol")!.insertAdjacentHTML("afterbegin", html),
            150,
          );
        }, fixture.fresh);
        const { observed, toasts } = await pending;
        const feedback = observeFeedback(fixture.decision, toasts, observed);
        const allow = fixture.decision === "Allow";
        const row = {
          decision: fixture.decision,
          item: { id },
          before: state(false),
          after: state(allow),
          observer_full_navigations: 0,
          ...feedback,
        };
        expect(cockpitVerdict(row, evidence[fixture.decision as "Allow" | "Deny"])).toBe(
          fixture.verdict,
        );
      } finally {
        await page.close();
      }
    });
  }
}
