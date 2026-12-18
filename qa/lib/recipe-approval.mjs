// Collect only fixed state names on failure. Never include dialog text or request data.
export async function observeApproval(page, preview, grant, phase, action) {
  try {
    return await action();
  } catch (error) {
    const visible = [];
    let control = 'absent';
    try {
      for (const id of ['grant-dialog', 'decision-blocked', 'decision-single', 'incomplete',
        'needs-adjustment', 'load-failed', 'prepare', 'activate-only', 'grant-confirm', 'sign-in']) {
        const locator = page.getByTestId('authority-' + id).filter({visible:true}).first();
        if (!await locator.isVisible()) continue;
        visible.push(id);
        if (id === (grant ? 'grant-confirm' : 'activate-only')) {
          control = await locator.isEnabled() ? 'enabled' : 'disabled';
        }
      }
    } catch {
      control = 'unknown';
    }
    const possible = env => preview?.environments?.[env]?.possible === true ? 'yes'
      : preview?.environments?.[env]?.possible === false ? 'no' : 'unknown';
    const reason = error?.name === 'TimeoutError' ? 'timeout' : 'failed';
    throw new Error('approval ' + (phase === 'button' || phase === 'click' ? phase : 'response') + ' ' + reason +
      ' expected=' + (grant ? 'grant' : 'activate') + ' control=' + control +
      ' dev=' + possible('dev') + ' prod=' + possible('prod') +
      ' visible=' + (visible.join(',') || 'none'));
  }
}
