// Sign-in feedback is a page-level toast on the open connector list since
// 66e7e17fd (apps/cockpit/src/features/connectors/connectors-page.tsx, the
// `connector.oauth.signin_finished` subscriber). The texts are the English
// `cn.signin.succeeded` and `cn.signin.failed` strings; a failure carries the
// provider reason as the toast description.
export const FEEDBACK = {
  Allow: 'Signed in again – the connection works.',
  Deny: 'Sign-in did not finish. Nothing was changed.',
};
export const REASON = 'provider_error';
export const TOAST_SELECTOR = '[data-sonner-toast]';

const matching = (decision, texts) => texts.filter(text => text.includes(FEEDBACK[decision]));

// `before` and `after` are the toast texts of the open list before the consent
// decision and once its feedback appeared. Exactly one new matching toast is the
// list's reaction to one sign-in signal; a stale toast does not count.
export function observeFeedback(decision, before, after) {
  const fresh = matching(decision, after).slice(matching(decision, before).length);
  return {
    observer_banner: fresh.length === 1,
    observer_reason: fresh.filter(text => text.includes(REASON)).length,
  };
}

// `signals` are the stream frames for this connector, `exchanges` the provider's
// token exchanges for its client, `untouched` whether the sibling stayed as it was.
export function cockpitVerdict(row, { signals, exchanges, untouched }) {
  const allow = row.decision === 'Allow';
  const outcome = allow ? 'succeeded' : 'failed';
  const reason = allow ? null : REASON;
  const streamMatches = signals.length === 1 && signals[0].outcome === outcome &&
    (signals[0].reason ?? null) === reason && signals[0].attention_id === 'connector:' + row.item.id;
  return streamMatches && row.observer_banner && row.observer_full_navigations === 0 &&
    row.observer_reason === (allow ? 0 : 1) &&
    row.after.credential_present === allow && !row.before.credential_present &&
    exchanges === (allow ? 1 : 0) && untouched ? 'passed' : 'failed';
}
