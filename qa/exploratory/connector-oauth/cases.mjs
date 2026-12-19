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
// and no `visibility: hidden`.
function readToasts(nodes) {
  const shown = element => {
    if (!element) return false;
    const box = element.getBoundingClientRect();
    return box.width > 0 && box.height > 0 && getComputedStyle(element).visibility !== 'hidden';
  };
  const text = element => (element ? element.textContent.trim() : null);
  return nodes.map(node => {
    const title = node.querySelector('[data-title]');
    const description = node.querySelector('[data-description]');
    return {
      title: text(title),
      description: text(description),
      visible: shown(node) && shown(title),
      description_visible: shown(description),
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
  const toasts = await page.locator(FRESH).evaluateAll(readToasts).catch(() => []);
  return { observed, toasts };
}

// `fresh` are the toasts the decision added to the open list, `observed` whether
// the wait for the decision's visible feedback succeeded. Exactly one visible
// toast with the decision's exact title is the list's reaction to one sign-in
// signal; `observer_reason` counts its visible descriptions equal to REASON.
export function observeFeedback(decision, fresh, observed) {
  const matches = fresh.filter(toast => toast.title === FEEDBACK[decision]);
  const shown = matches.filter(toast => toast.visible);
  return {
    observer_banner: observed === true && matches.length === 1 && shown.length === 1,
    observer_reason: shown.filter(toast => toast.description_visible && toast.description === REASON).length,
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
