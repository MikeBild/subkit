import { expect, test } from "bun:test";
import { knEn } from "../../apps/cockpit/src/lib/i18n/kn";

const { FEEDBACK, REASON, TOAST_SELECTOR, cockpitVerdict, observeFeedback } = await import(
  new URL("../exploratory/connector-oauth/cases.mjs", import.meta.url).href
);

type Toast = {
  title: string | null;
  description: string | null;
  visible: boolean;
  description_visible: boolean;
};
const id = "a0134fa5-0c2c-4983-9231-4e8b1d92392e";
const toast = (title: string, description: string | null = null, visible = true): Toast => ({
  title,
  description,
  visible,
  description_visible: description !== null && visible,
});
const allowToast = toast(FEEDBACK.Allow);
const denyToast = toast(FEEDBACK.Deny, REASON);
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
const denyRow = (feedback: { observer_banner: boolean; observer_reason: number }) => ({
  decision: "Deny",
  item: { id },
  before: state(false),
  after: state(false),
  observer_full_navigations: 0,
  ...feedback,
});
const denyEvidence = { signals: [signal("failed", REASON)], exchanges: 0, untouched: true };

test("bug #1469: feedback strings follow the Cockpit page-level sign-in toast", () => {
  expect(FEEDBACK.Allow).toBe(knEn["cn.signin.succeeded"]);
  expect(FEEDBACK.Deny).toBe(knEn["cn.signin.failed"]);
  expect(REASON).toBe("provider_error");
  expect(TOAST_SELECTOR).toBe("[data-sonner-toast]");
});

test("bug #1469: a fresh visible Allow toast in the open list passes the Allow case", () => {
  const feedback = observeFeedback("Allow", [allowToast], true);
  expect(feedback).toEqual({ observer_banner: true, observer_reason: 0 });
  expect(cockpitVerdict(allowRow(feedback), allowEvidence)).toBe("passed");
});

test("bug #1469: the v14.12.0 observation without page-level feedback still fails", () => {
  const feedback = observeFeedback("Allow", [], false);
  expect(feedback).toEqual({ observer_banner: false, observer_reason: 0 });
  expect(cockpitVerdict(allowRow(feedback), allowEvidence)).toBe("failed");
});

test("bug #1469: hidden feedback or a timed-out wait fails closed", () => {
  expect(observeFeedback("Allow", [toast(FEEDBACK.Allow, null, false)], true).observer_banner).toBe(
    false,
  );
  expect(
    observeFeedback("Allow", [toast(FEEDBACK.Allow, null, false)], false).observer_banner,
  ).toBe(false);
  expect(observeFeedback("Allow", [allowToast], false).observer_banner).toBe(false);
  const hiddenReason = { ...denyToast, description_visible: false };
  expect(observeFeedback("Deny", [hiddenReason], true)).toEqual({
    observer_banner: true,
    observer_reason: 0,
  });
});

test("bug #1469: duplicated, wrong-decision or inexact-title toasts are not one success reaction", () => {
  expect(observeFeedback("Allow", [allowToast, allowToast], true).observer_banner).toBe(false);
  expect(observeFeedback("Allow", [denyToast], true).observer_banner).toBe(false);
  expect(observeFeedback("Allow", [denyToast, allowToast], true).observer_banner).toBe(true);
  expect(observeFeedback("Allow", [toast(`${FEEDBACK.Allow} Again.`)], true).observer_banner).toBe(
    false,
  );
});

test("bug #1469: the Deny toast must carry exactly provider_error and the Allow toast must not", () => {
  expect(observeFeedback("Deny", [allowToast, denyToast], true)).toEqual({
    observer_banner: true,
    observer_reason: 1,
  });
  expect(observeFeedback("Deny", [toast(FEEDBACK.Deny)], true)).toEqual({
    observer_banner: true,
    observer_reason: 0,
  });
  for (const description of ["provider_error_extra", "xprovider_error", "provider_error: x"]) {
    const feedback = observeFeedback("Deny", [toast(FEEDBACK.Deny, description)], true);
    expect(feedback).toEqual({ observer_banner: true, observer_reason: 0 });
    expect(cockpitVerdict(denyRow(feedback), denyEvidence)).toBe("failed");
  }
  expect(observeFeedback("Allow", [toast(FEEDBACK.Allow, REASON)], true).observer_reason).toBe(1);
  const deny = denyRow(observeFeedback("Deny", [denyToast], true));
  expect(cockpitVerdict(deny, denyEvidence)).toBe("passed");
  expect(cockpitVerdict({ ...deny, observer_reason: 0 }, denyEvidence)).toBe("failed");
  expect(cockpitVerdict({ ...deny, after: state(true) }, denyEvidence)).toBe("failed");
  expect(cockpitVerdict(deny, { ...denyEvidence, exchanges: 1 })).toBe("failed");
});

test("bug #1469: credential, matching event, sibling and navigation checks stay in force", () => {
  const row = allowRow(observeFeedback("Allow", [allowToast], true));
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
