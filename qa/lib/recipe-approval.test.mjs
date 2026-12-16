import assert from 'node:assert/strict';
import {test} from 'node:test';
import {observeApproval} from './recipe-approval.mjs';

const preview = {environments:{dev:{possible:true},prod:{possible:false}}};
const page = (...ids) => ({
  getByTestId(id) {
    return {
      filter({visible}) { assert.equal(visible,true); return this; },
      first() { return this; },
      async isVisible() { return ids.includes(id); },
      async isEnabled() { return false; },
    };
  },
});
const timeout = async () => { throw Object.assign(new Error('private output'),{name:'TimeoutError'}); };
test('an absent grant keeps the actual dialog state without raw output', async () => {
  const view = page('authority-grant-dialog','authority-decision-blocked');
  await assert.rejects(observeApproval(view,preview,true,'button',timeout), {
    message:'approval button timeout expected=grant control=absent dev=yes prod=no visible=grant-dialog,decision-blocked',
  });
});
test('submission timeout distinguishes disabled activation from a missing button', async () => {
  await assert.rejects(observeApproval(page('authority-activate-only'),{},false,'response',timeout), {
    message:'approval response timeout expected=activate control=disabled dev=unknown prod=unknown visible=activate-only',
  });
});
test('a closed page still fails without passing through exception text', async () => {
  await assert.rejects(observeApproval(null,null,true,'response',timeout), {
    message:'approval response timeout expected=grant control=unknown dev=unknown prod=unknown visible=none',
  });
});
test('success returns the original response and does not repeat the action', async () => {
  let calls = 0;
  const response = [{}];
  assert.equal(await observeApproval(null,preview,true,'response',async () => {
    calls++;
    return response;
  }),response);
  assert.equal(calls,1);
});
test('click failure remains distinct from an outstanding response',async () => {
  await assert.rejects(observeApproval(page('authority-grant-confirm'),preview,true,'click',timeout),
    /approval click timeout expected=grant control=disabled/);
});
