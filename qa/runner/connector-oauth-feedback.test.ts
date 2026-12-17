import { expect, test } from "bun:test";
import { knEn } from "../../apps/cockpit/src/lib/i18n/kn";

const { FEEDBACK, REASON, TOAST_SELECTOR, cockpitVerdict, observeFeedback } = await import(
  new URL("../exploratory/connector-oauth/cases.mjs", import.meta.url).href
);

const id = "a0134fa5-0c2c-4983-9231-4e8b1d92392e";
const allowToast = FEEDBACK.Allow;
const denyToast = `${FEEDBACK.Deny}\n${REASON}`;
const state = (present: boolean) => ({
  health: "ok",
  needs_reauth: false,
  credential_mode: present ? "oauth2" : null,
  credential_present: present,
});
const signal = (outcome: string, reason: string | null) => ({
  connector_id: id,
  connector_slug: "consent-fixture",
  attention_id: `connector:${id}`,
  outcome,
  reason,
});
const allowRow = (feedback: { observer_banner: boolean; observer_reason: number }) => ({
  decision: "Allow",
  item: { id },
  before: state(false),
  after: state(true),
  observer_full_navigations: 0,
  ...feedback,
});
const allowEvidence = {
  signals: [signal("succeeded", null)],
  exchanges: 1,
  untouched: true,
};

test("bug #1469: feedback strings follow the Cockpit page-level sign-in toast", () => {
  expect(FEEDBACK.Allow).toBe(knEn["cn.signin.succeeded"]);
  expect(FEEDBACK.Deny).toBe(knEn["cn.signin.failed"]);
  expect(REASON).toBe("provider_error");
  expect(TOAST_SELECTOR).toBe("[data-sonner-toast]");
});

test("bug #1469: a fresh Allow toast in the open list passes the Allow case", () => {
  const feedback = observeFeedback("Allow", [], [allowToast]);
  expect(feedback).toEqual({ observer_banner: true, observer_reason: 0 });
  expect(cockpitVerdict(allowRow(feedback), allowEvidence)).toBe("passed");
});

test("bug #1469: the v14.12.0 observation without page-level feedback still fails", () => {
  const feedback = observeFeedback("Allow", [], []);
  expect(feedback).toEqual({ observer_banner: false, observer_reason: 0 });
  expect(cockpitVerdict(allowRow(feedback), allowEvidence)).toBe("failed");
});

test("bug #1469: a stale or duplicated toast is not a reaction to one success signal", () => {
  expect(observeFeedback("Allow", [allowToast], [allowToast]).observer_banner).toBe(false);
  expect(observeFeedback("Allow", [], [allowToast, allowToast]).observer_banner).toBe(false);
  expect(observeFeedback("Allow", [], [denyToast]).observer_banner).toBe(false);
  expect(observeFeedback("Allow", [denyToast], [denyToast, allowToast]).observer_banner).toBe(true);
});

test("bug #1469: the Deny toast must name provider_error and the Allow toast must not", () => {
  expect(observeFeedback("Deny", [allowToast], [allowToast, denyToast])).toEqual({
    observer_banner: true,
    observer_reason: 1,
  });
  expect(observeFeedback("Deny", [], [FEEDBACK.Deny])).toEqual({
    observer_banner: true,
    observer_reason: 0,
  });
  const deny = {
    decision: "Deny",
    item: { id },
    before: state(false),
    after: state(false),
    observer_full_navigations: 0,
    ...observeFeedback("Deny", [], [denyToast]),
  };
  const evidence = { signals: [signal("failed", REASON)], exchanges: 0, untouched: true };
  expect(cockpitVerdict(deny, evidence)).toBe("passed");
  expect(cockpitVerdict({ ...deny, observer_reason: 0 }, evidence)).toBe("failed");
  expect(cockpitVerdict({ ...deny, after: state(true) }, evidence)).toBe("failed");
  expect(cockpitVerdict(deny, { ...evidence, exchanges: 1 })).toBe("failed");
});

test("bug #1469: credential, matching event, sibling and navigation checks stay in force", () => {
  const row = allowRow(observeFeedback("Allow", [], [allowToast]));
  expect(cockpitVerdict({ ...row, observer_full_navigations: 1 }, allowEvidence)).toBe("failed");
  expect(cockpitVerdict({ ...row, after: state(false) }, allowEvidence)).toBe("failed");
  expect(cockpitVerdict({ ...row, before: state(true) }, allowEvidence)).toBe("failed");
  expect(cockpitVerdict(row, { ...allowEvidence, untouched: false })).toBe("failed");
  expect(cockpitVerdict(row, { ...allowEvidence, exchanges: 0 })).toBe("failed");
  expect(cockpitVerdict(row, { ...allowEvidence, signals: [] })).toBe("failed");
  expect(
    cockpitVerdict(row, {
      ...allowEvidence,
      signals: [signal("succeeded", null), signal("succeeded", null)],
    }),
  ).toBe("failed");
  expect(cockpitVerdict(row, { ...allowEvidence, signals: [signal("failed", REASON)] })).toBe(
    "failed",
  );
  expect(
    cockpitVerdict(row, {
      ...allowEvidence,
      signals: [{ ...signal("succeeded", null), attention_id: "connector:other" }],
    }),
  ).toBe("failed");
});
