import assert from 'node:assert/strict';
import test from 'node:test';
import { openManualSettings } from './manual-settings.mjs';

for (const initial of [false, true]) {
  test('manual settings stay visible when initially ' + (initial ? 'open' : 'closed'), async () => {
    let open = initial;
    const calls = [];
    const panel = {
      getAttribute: async name => name === 'open' && open ? '' : null,
      locator: selector => ({
        click: async () => {
          assert.equal(selector, 'summary[data-i18n="advanced"]');
          open = !open;
        },
        waitFor: async ({ state }) => {
          assert.equal(state, 'visible');
          assert.equal(open, true);
          calls.push(selector);
        },
      }),
    };
    await openManualSettings({
      locator: selector => selector === '#api-key' ? selector : {
        filter: ({ has }) => {
          assert.equal(selector, '#settings-form details');
          assert.equal(has, '#api-key');
          return panel;
        },
      },
    });
    assert.deepEqual(calls, ['#api-key', '#save-key']);
  });
}
