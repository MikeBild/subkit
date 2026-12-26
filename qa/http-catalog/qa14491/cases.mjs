// QA-14491 catalog category rename journeys. `exercise` does I/O only through the injected port and
// records what it saw; `judge` is the pure verdict against the catalog criterion.
//   ports.call(path, {as, method, body})   Engine HTTP as a named principal; answers {status, body}
// Principals: "writer" (the bootstrap owner's own key, writes every fixture) and "reader" (a separately
// invited member, the independent HTTP readback).
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';

export const ids = [
  'category-purpose-preservation-survives-rename',
  'category-reverse-rename-restores-original-name',
];
export const expected = [
  'Renaming with preserve_purpose keeps the existing manual purpose and ownership instead of replacing it with the request text.',
  'A rename can be reversed into its former name, keeping the original member ID without a duplicate.',
];
// The independent readback principal of each journey.
export const readers = ['reader', 'reader'];

const status = reply => ({http: reply.status, code: reply.body?.code ?? null});
const now = () => new Date().toISOString();
const metadata = row => row && {purpose: row.purpose ?? null, purpose_source: row.purpose_source ?? null,
  revision: row.revision ?? null, total: row.total};

// Pure verdict over the recorded observations.
export function judge(index, a) {
  try {
    if (index === 0) {
      assert.equal(a.seeded.http, 200, 'saving the manual purpose must succeed');
      assert.equal(a.before?.purpose, a.purpose, 'the reader must see the manual purpose before the rename');
      assert.equal(a.before?.purpose_source, 'human', 'the reader must see the purpose owned by a human before the rename');
      assert.notEqual(a.requested, a.purpose, 'the rename must send a different replacement text');
      assert.equal(a.renamed.http, 200, 'the rename with preserve_purpose must succeed');
      assert.notEqual(a.after?.purpose, a.requested, 'the rename must not replace the manual purpose with the request text');
      assert.equal(a.after?.purpose, a.purpose, 'the renamed category must keep the manual purpose');
      assert.equal(a.after?.purpose_source, 'human', 'the renamed category must keep the purpose owned by a human');
      assert.equal(a.after?.total, 1, 'the renamed category must hold the member');
      assert.equal(a.member, a.to, 'the member must reopen in the renamed category');
      assert.equal(a.old, null, 'the former name must no longer be listed');
    } else {
      assert.equal(a.first.http, 200, 'the first rename must succeed');
      assert.equal(a.moved, a.to, 'after the first rename the member must reopen in the intermediate category');
      assert.equal(a.back.http, 200, 'renaming back into the original name must succeed');
      assert.equal(a.restored?.id, a.entry, 'the member must keep its original ID');
      assert.equal(a.restored?.category, a.from, 'the member must reopen in the original category');
      assert.equal(a.final?.total, 1, 'the original category must hold exactly one member');
      assert.equal(a.absent, null, 'the intermediate name must no longer be listed');
      assert.deepEqual(a.inventory, {original: [a.entry], intermediate: []}, 'the inbox must hold the original item once, without a duplicate');
    }
    return {status: 'passed', expected: expected[index], actual: a};
  } catch (error) {
    return {status: 'failed', expected: expected[index], actual: a, diagnostic: error.message};
  }
}

// I/O through the injected port; fixtures are written by the writer, every judged read by the reader.
export async function exercise(index, {call}) {
  const actual = {};
  const as = readers[index];
  // A fixture step or a readback that must answer 2xx; judged writes use `call` directly.
  const ok = async (path, options = {}) => {
    const reply = await call(path, options);
    if (reply.status < 200 || reply.status > 299) throw new Error(`${options.method ?? 'GET'} ${path.split('?')[0]} HTTP ${reply.status} ${reply.body?.code ?? ''} ${reply.body?.message ?? ''}`.trim());
    return reply.body;
  };
  const items = '/v1/intake/items';
  const collect = (title, category) => ok(items, {as: 'writer', method: 'POST', body: {
    title, body: 'Synthetic inbox content.', captured_at: now(), client_request_id: randomUUID(), category,
  }});
  const summary = async category => (await ok('/v1/categories', {as})).categories.find(row => row.category === category) ?? null;
  const reopen = id => ok(items + '/' + id, {as});
  const members = async category => (await ok(items + '?category=' + encodeURIComponent(category), {as})).items.map(item => item.id).sort();
  // Rename (or edit in place when from === to) with the revisions the reader currently sees.
  const rename = async (from, to, body = {}) => {
    const source = await summary(from), target = from === to ? source : await summary(to);
    return call('/v1/categories/' + encodeURIComponent(from) + '/rename', {as: 'writer', method: 'POST', body: {
      to, purpose: null, aliases: [], expected_source_revision: source?.revision ?? null,
      expected_target_revision: target?.revision ?? null, ...body,
    }});
  };
  try {
    if (index === 0) {
      const from = actual.from = 'qa14491-preserve-purpose', to = actual.to = 'qa14491-purpose-renamed';
      actual.purpose = 'São Paulo · 配送 routes kept by hand';
      actual.requested = 'Do not substitute this request text';
      const entry = await collect('Preserve purpose fixture', from);
      actual.seeded = status(await rename(from, from, {purpose: actual.purpose}));
      actual.before = metadata(await summary(from));
      const renamed = await rename(from, to, {purpose: actual.requested, preserve_purpose: true});
      actual.renamed = status(renamed);
      actual.message = renamed.body?.message ?? null;
      actual.after = metadata(await summary(to));
      actual.member = (await reopen(entry.id)).category ?? null;
      actual.old = metadata(await summary(from));
    } else {
      const from = actual.from = 'qa14491-return-original', to = actual.to = 'qa14491-return-intermediate';
      const entry = await collect('Reverse rename fixture', from);
      actual.entry = entry.id;
      const first = await rename(from, to);
      actual.first = status(first);
      actual.moved = (await reopen(entry.id)).category ?? null;
      const back = await rename(to, from);
      actual.back = status(back);
      actual.message = back.body?.message ?? null;
      const restored = await reopen(entry.id);
      actual.restored = {id: restored.id ?? null, category: restored.category ?? null};
      actual.final = metadata(await summary(from));
      actual.absent = metadata(await summary(to));
      actual.inventory = {original: await members(from), intermediate: await members(to)};
    }
    return judge(index, actual);
  } catch (error) {
    const blocked = error.name === 'TimeoutError' || error.cause?.code === 'ECONNREFUSED';
    return {status: blocked ? 'blocked' : 'failed', expected: expected[index], actual, reason: error.message};
  }
}
