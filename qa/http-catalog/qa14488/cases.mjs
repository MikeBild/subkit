// QA-14488 branding and catalog category journeys. `exercise` does I/O only through injected ports and
// records what it saw; `judge` is the pure verdict against the catalog criterion.
//   ports.call(path, {as, method, body})   Engine HTTP as a named principal; answers {status, body}
//   ports.asset(path, {as})                binary read as a named principal; answers {status, type, sha256, png}
// Principals: "writer" (the bootstrap owner's own key, writes every fixture), "admin" (a separately invited
// administrator, the branding readback) and "reader" (a separately invited member, the category readback).
import assert from 'node:assert/strict';
import {deflateSync} from 'node:zlib';

export const ids = [
  'branding-administrator-rejects-over-limit-pixel-count',
  'catalog-category-open-intake-counters-track-review-transition',
  'category-alias-normalization-collapses-equivalent-labels',
  'category-last-member-removal-invalidates-edit',
];
export const expected = [
  'A 4,000,000-pixel PNG is accepted. A 4,002,000-pixel PNG is rejected with HTTP 400 branding_image_invalid and the previous logo and revision remain unchanged.',
  'Advancing one of two inbox items into review changes the category counters from two collected to one collected and one reviewing without changing total inventory.',
  'Equivalent Unicode and case spellings remain a single saved alias while a distinct label remains separate.',
  'An edit for a category whose last object moved out is refused with 409 conflict and does not recreate the empty category.',
];
// The independent readback principal of each journey.
export const readers = ['admin', 'reader', 'reader', 'reader'];

// --- PNG fixture: a solid-colour RGB image, built in-process ----------------------------------
const crcTable = Array.from({length: 256}, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});
const crc32 = bytes => {
  let c = 0xffffffff;
  for (const byte of bytes) c = crcTable[(c ^ byte) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
};
const chunk = (type, data) => {
  const body = Buffer.concat([Buffer.from(type, 'ascii'), data]);
  const length = Buffer.alloc(4), crc = Buffer.alloc(4);
  length.writeUInt32BE(data.length);crc.writeUInt32BE(crc32(body));
  return Buffer.concat([length, body, crc]);
};
export function png(width, height, rgb = [0x16, 0x4e, 0x63]) {
  const header = Buffer.alloc(13);
  header.writeUInt32BE(width, 0);header.writeUInt32BE(height, 4);
  header[8] = 8;header[9] = 2; // 8-bit truecolour, no interlace
  const row = Buffer.alloc(1 + 3 * width);
  for (let x = 0; x < width; x++) row.set(rgb, 1 + 3 * x);
  const raw = Buffer.alloc(row.length * height);
  for (let y = 0; y < height; y++) row.copy(raw, y * row.length);
  return Buffer.concat([Buffer.from('89504e470d0a1a0a', 'hex'), chunk('IHDR', header),
    chunk('IDAT', deflateSync(raw, {level: 9})), chunk('IEND', Buffer.alloc(0))]);
}

// Equivalent spellings: Unicode compatibility forms, combining marks, surrounding space and letter case.
export const aliasKey = alias => alias.normalize('NFKC').trim().toLocaleLowerCase('en-US').normalize('NFKC');

const status = reply => ({http: reply.status, code: reply.body?.code ?? null});
const now = () => new Date().toISOString();
const unique = () => Math.random().toString(36).slice(2, 10);

// Pure verdict over the recorded observations.
export function judge(index, a) {
  try {
    if (index === 0) {
      assert.equal(a.accepted.http, 200, 'the 4,000,000-pixel PNG must be saved with HTTP 200');
      assert.ok(a.baseline.revision > a.initial.revision, 'saving the 4,000,000-pixel PNG must create a new revision');
      assert.equal(a.baseline.subtitle, a.subtitles.accepted, 'the administrator reader must see the saved subtitle');
      assert.equal(a.baseline.light, true, 'the administrator reader must see a saved light logo');
      assert.equal(a.before.status, 200, 'the saved logo must be readable at its revision');
      assert.equal(a.before.png, true, 'the saved logo must be a PNG');
      assert.deepEqual(a.rejected, {http: 400, code: 'branding_image_invalid'}, 'the 4,002,000-pixel PNG must be refused with HTTP 400 branding_image_invalid');
      assert.equal(a.final.revision, a.baseline.revision, 'the refused upload must not change the revision');
      assert.equal(a.final.subtitle, a.baseline.subtitle, 'the refused upload must not change the saved subtitle');
      assert.equal(a.after.status, 200, 'the saved logo must stay readable after the refused upload');
      assert.equal(a.after.sha256, a.before.sha256, 'the refused upload must not change the saved logo');
    } else if (index === 1) {
      assert.equal(a.changed.http, 200, 'moving the inbox item into review must succeed');
      assert.deepEqual(a.before.intake_open, {collected: 2, reviewing: 0}, 'before the transition the category must count two collected items');
      assert.equal(a.before.total, 2, 'before the transition the category must hold both items');
      assert.deepEqual(a.after.intake_open, {collected: 1, reviewing: 1}, 'after the transition the category must count one collected and one reviewing item');
      assert.equal(a.after.total, a.before.total, 'the transition must not change the total inventory');
      assert.equal(a.after.intake, 2, 'the transition must keep both items counted as inbox items');
      assert.equal(a.target, 'reviewing', 'the advanced item must reopen as reviewing');
      assert.equal(a.sibling, 'collected', 'the other item must reopen as collected');
    } else if (index === 2) {
      assert.equal(a.changed.http, 200, 'saving the aliases must succeed');
      const classes = new Map();
      for (const alias of a.aliases ?? []) classes.set(aliasKey(alias), [...(classes.get(aliasKey(alias)) ?? []), alias]);
      for (const label of a.classes) assert.equal(classes.get(aliasKey(label))?.length ?? 0, 1, `exactly one saved alias must stand for "${label}"`);
      assert.equal(a.aliases.length, a.classes.length, 'only the distinct labels may be saved');
      assert.equal(a.member, a.category, 'the category member must stay in the category');
    } else {
      assert.equal(a.updated.http, 200, 'the metadata update before the move must succeed');
      assert.equal(a.snapshot?.purpose, a.purpose, 'the reader must see the updated purpose before the move');
      assert.equal(a.moved.http, 200, 'moving the last member out must succeed');
      assert.deepEqual(a.refused, {http: 409, code: 'conflict'}, 'the edit of the emptied category must be refused with 409 conflict');
      assert.equal(a.member, a.to, 'the moved item must stay in its new category');
      assert.equal(a.target, 1, 'the new category must hold the moved item');
      assert.equal(a.old, null, 'the emptied category must not be recreated');
    }
    return {status: 'passed', expected: expected[index], actual: a};
  } catch (error) {
    return {status: 'failed', expected: expected[index], actual: a, diagnostic: error.message};
  }
}

function draft(revision, subtitle, bytes) {
  return {revision, display_name: null, subtitle, palette: 'teal', logos: {
    light: {operation: 'replace', mime_type: 'image/png', content_base64: bytes.toString('base64')},
    dark: {operation: 'keep'},
  }};
}

// I/O through the injected ports; fixtures are written by the writer, every judged read by the independent principal.
export async function exercise(index, {call, asset}) {
  const actual = {};
  const as = readers[index];
  // A fixture step or a readback that must answer 2xx; judged writes use `call` directly.
  const ok = async (path, options = {}) => {
    const reply = await call(path, options);
    if (reply.status < 200 || reply.status > 299) throw new Error(`${options.method ?? 'GET'} ${path.split('?')[0]} HTTP ${reply.status} ${reply.body?.code ?? ''}`.trim());
    return reply.body;
  };
  const items = '/v1/intake/items';
  const collect = (title, category) => ok(items, {as: 'writer', method: 'POST', body: {
    title, body: 'Synthetic inbox content.', captured_at: now(), client_request_id: 'qa14488-' + unique(), category,
  }});
  const summary = async category => (await ok('/v1/categories', {as})).categories.find(row => row.category === category) ?? null;
  const reopen = async id => ok(items + '/' + id, {as});
  const edit = (name, current, body) => call('/v1/categories/' + name + '/rename', {as: 'writer', method: 'POST', body: {
    to: name, purpose: null, aliases: [], expected_source_revision: current?.revision ?? null,
    expected_target_revision: current?.revision ?? null, ...body,
  }});
  try {
    if (index === 0) {
      const branding = '/v1/tenant/branding';
      const read = async () => {const row = await ok(branding, {as});return {revision: row.revision, subtitle: row.subtitle, light: row.logos?.light ?? null};};
      const logo = revision => asset(branding + '/logo?theme=light&revision=' + revision, {as});
      const maximum = png(2000, 2000), excess = png(2001, 2000);
      actual.pixels = {accepted: 2000 * 2000, rejected: 2001 * 2000};
      actual.bytes = {accepted: maximum.length, rejected: excess.length};
      actual.subtitles = {accepted: 'Maximum allowed logo', rejected: 'Over-limit logo'};
      actual.initial = await read();
      actual.accepted = status(await call(branding, {as: 'writer', method: 'PUT', body: draft(actual.initial.revision, actual.subtitles.accepted, maximum)}));
      actual.baseline = await read();
      actual.before = await logo(actual.baseline.revision);
      actual.rejected = status(await call(branding, {as: 'writer', method: 'PUT', body: draft(actual.baseline.revision, actual.subtitles.rejected, excess)}));
      actual.final = await read();
      actual.after = await logo(actual.final.revision);
    } else if (index === 1) {
      const category = 'qa14488-open-review';
      const target = await collect('Review the synthetic route', category);
      const sibling = await collect('Leave this route collected', category);
      const counters = row => row && {total: row.total, intake: row.counts?.intake ?? null, intake_open: row.intake_open ?? null};
      actual.before = counters(await summary(category));
      actual.changed = status(await call(items + '/' + target.id, {as: 'writer', method: 'PATCH', body: {expected_version: target.version, state: 'reviewing'}}));
      const after = counters(await summary(category));
      actual.after = after && {...after};
      actual.target = (await reopen(target.id)).state ?? null;
      actual.sibling = (await reopen(sibling.id)).state ?? null;
    } else if (index === 2) {
      const category = actual.category = 'qa14488-alias-normalization';
      const entry = await collect('Alias normalization fixture', category);
      // Fullwidth and padded, lower case, composed and decomposed umlaut, and one distinct label.
      const aliases = ['  \uff32oute  ', 'route', 'N\u00f6rd', 'No\u0308rd', 'express'];
      actual.submitted = aliases;
      actual.classes = ['route', 'n\u00f6rd', 'express'];
      actual.changed = status(await edit(category, await summary(category), {purpose: 'Optional alias lookup', aliases}));
      actual.aliases = (await summary(category))?.aliases ?? null;
      actual.member = (await reopen(entry.id)).category ?? null;
    } else {
      const from = 'qa14488-empty-after-move', to = actual.to = 'qa14488-current-member';
      actual.purpose = 'Fresh purpose';
      const entry = await collect('Last member fixture', from);
      actual.updated = status(await edit(from, await summary(from), {purpose: actual.purpose}));
      const snapshot = await summary(from);
      actual.snapshot = snapshot && {purpose: snapshot.purpose ?? null, revision: snapshot.revision ?? null, total: snapshot.total};
      actual.moved = status(await call(items + '/' + entry.id, {as: 'writer', method: 'PATCH', body: {expected_version: entry.version, category: to}}));
      const refused = await edit(from, snapshot, {purpose: 'Must not restore empty category'});
      actual.refused = status(refused);
      actual.message = refused.body?.message ?? null;
      actual.member = (await reopen(entry.id)).category ?? null;
      actual.target = (await summary(to))?.total ?? null;
      const old = await summary(from);
      actual.old = old && {total: old.total, purpose: old.purpose ?? null, revision: old.revision ?? null};
    }
    return judge(index, actual);
  } catch (error) {
    const blocked = error.name === 'TimeoutError' || error.cause?.code === 'ECONNREFUSED';
    return {status: blocked ? 'blocked' : 'failed', expected: expected[index], actual, reason: error.message};
  }
}
