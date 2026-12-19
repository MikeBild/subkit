// Sign-in feedback is a page-level toast on the open connector list since
// 66e7e17fd (apps/cockpit/src/features/connectors/connectors-page.tsx, the
// `connector.oauth.signin_finished` subscriber). The titles are the English
// `cn.signin.succeeded` and `cn.signin.failed` strings; a failure carries the
// provider reason as the toast description.
export const FEEDBACK = {
  Allow: 'Signed in again – the connection works.',
  Deny: 'Sign-in did not finish. Nothing was changed.',
};
export const REASON = 'provider_error';
export const TOAST_SELECTOR = '[data-sonner-toast]';
// Toasts already in the open list before a consent decision carry this mark, so
// only a toast the decision produced counts as the list's reaction.
export const SEEN = 'data-qa-seen';
const FRESH = `${TOAST_SELECTOR}:not([${SEEN}])`;

export async function markSeenToasts(page) {
  await page.locator(TOAST_SELECTOR).evaluateAll((nodes, seen) => {
    for (const node of nodes) node.setAttribute(seen, '');
  }, SEEN);
}

// Runs in the browser. Visibility follows Playwright's rule: a non-empty box
// and no `visibility: hidden`. `reasons` counts the toast's visible elements
// whose own text is exactly the reason, the way an exact `getByText` count does:
// an element counts unless a child element already carries the same text.
function readToasts(nodes, reason) {
  const shown = element => {
    if (!element) return false;
    const box = element.getBoundingClientRect();
    return box.width > 0 && box.height > 0 && getComputedStyle(element).visibility !== 'hidden';
  };
  const exact = element => element.textContent.trim() === reason;
  return nodes.map(node => {
    const title = node.querySelector('[data-title]');
    const reasons = [...node.querySelectorAll('*')].filter(element =>
      exact(element) && ![...element.children].some(exact) && shown(element)).length;
    return {
      title: title ? title.textContent.trim() : null,
      visible: shown(node) && shown(title),
      reasons,
    };
  });
}

// Starts waiting for a fresh, visible toast whose title is exactly the decision's
// feedback. `observed` is false when no such toast became visible in time; the
// snapshot of every fresh toast is taken either way.
export async function awaitFeedback(page, decision, timeout = 20000) {
  const observed = await page.waitForFunction(({ selector, title }) =>
    [...document.querySelectorAll(selector)].some(node => {
      const heading = node.querySelector('[data-title]');
      if (!heading || heading.textContent.trim() !== title) return false;
      return [node, heading].every(element => {
        const box = element.getBoundingClientRect();
        return box.width > 0 && box.height > 0 && getComputedStyle(element).visibility !== 'hidden';
      });
    }), { selector: FRESH, title: FEEDBACK[decision] }, { timeout })
    .then(() => true, () => false);
  const toasts = await page.locator(FRESH).evaluateAll(readToasts, REASON).catch(() => []);
  return { observed, toasts };
}

// `fresh` are the toasts the decision added to the open list, `observed` whether
// the wait for the decision's visible feedback succeeded. Exactly one visible
// toast with the decision's exact title is the list's reaction to one sign-in
// signal; `observer_reason` counts every visible element in it whose text is
// exactly REASON, so a Deny toast passes only with exactly one such reason.
export function observeFeedback(decision, fresh, observed) {
  const matches = fresh.filter(toast => toast.title === FEEDBACK[decision]);
  const shown = matches.filter(toast => toast.visible);
  return {
    observer_banner: observed === true && matches.length === 1 && shown.length === 1,
    observer_reason: shown.reduce((sum, toast) => sum + toast.reasons, 0),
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
