import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DAY_MS, cockpitDate, httpDate, sunsetPath, startRetiringVendor, vendorAnswer, wholeSecond } from './retiring-vendor.mjs';

const MAR_10_2028 = Date.UTC(2028, 2, 10, 0, 0, 0);

test('httpDate writes the IMF-fixdate of RFC 9110 that a Sunset header carries', () => {
  assert.equal(httpDate(MAR_10_2028), 'Fri, 10 Mar 2028 00:00:00 GMT');
  assert.equal(Date.parse(httpDate(MAR_10_2028)), MAR_10_2028);
});

test('wholeSecond drops milliseconds, so the header and the expected deadline are the same instant', () => {
  assert.equal(wholeSecond(MAR_10_2028 + 999), MAR_10_2028);
  assert.equal(60 * DAY_MS, 5_184_000_000);
});

test('a sunset path answers 200 with Deprecation and the encoded Sunset instant', () => {
  const answer = vendorAnswer(sunsetPath(MAR_10_2028));
  assert.equal(answer.status, 200);
  assert.deepEqual(answer.headers, { deprecation: 'true', sunset: 'Fri, 10 Mar 2028 00:00:00 GMT' });
  assert.equal(answer.case, 'sunset');
});

test('a sunset in the past is answered the same way, only the date differs', () => {
  const past = Date.UTC(2020, 0, 1);
  assert.deepEqual(vendorAnswer(sunsetPath(past)).headers, { deprecation: 'true', sunset: 'Wed, 01 Jan 2020 00:00:00 GMT' });
});

test('the undated path announces the deprecation without a Sunset header', () => {
  const answer = vendorAnswer('/deprecated');
  assert.equal(answer.status, 200);
  assert.deepEqual(answer.headers, { deprecation: 'true' });
});

test('gone answers 410, missing answers 404, ok answers 200 without deprecation headers', () => {
  assert.deepEqual([vendorAnswer('/gone').status, vendorAnswer('/gone').headers], [410, {}]);
  assert.deepEqual([vendorAnswer('/missing').status, vendorAnswer('/missing').headers], [404, {}]);
  assert.deepEqual([vendorAnswer('/ok').status, vendorAnswer('/ok').headers], [200, {}]);
});

test('unknown paths and malformed sunset paths are a plain 400, never a deprecation signal', () => {
  for (const path of ['/', '/admin', '/sunset/abc', '/sunset/', '/sunset/1.5']) {
    const answer = vendorAnswer(path);
    assert.equal(answer.status, 400, path);
    assert.deepEqual(answer.headers, {}, path);
  }
});

test('query strings do not change the answer', () => {
  assert.equal(vendorAnswer('/gone?x=1').status, 410);
});

test('cockpitDate formats the deadline the way the Cockpit names it, in UTC', () => {
  assert.equal(cockpitDate('en', new Date(MAR_10_2028).toISOString()), 'Mar 10, 2028');
  assert.equal(cockpitDate('de', new Date(MAR_10_2028).toISOString()), '10.03.2028');
});

test('the vendor fixture answers over HTTP and logs every request with the headers it sent', async () => {
  const log = join(mkdtempSync(join(tmpdir(), 'vendor-')), 'requests.jsonl');
  const vendor = await startRetiringVendor({ port: 0, log });
  try {
    const base = `http://127.0.0.1:${vendor.port}`;
    const sunset = await fetch(base + sunsetPath(MAR_10_2028));
    assert.equal(sunset.status, 200);
    assert.equal(sunset.headers.get('sunset'), 'Fri, 10 Mar 2028 00:00:00 GMT');
    assert.equal(sunset.headers.get('deprecation'), 'true');
    assert.deepEqual(await sunset.json(), { items: [{ id: 'synthetic-1' }] });
    assert.equal((await fetch(base + '/gone')).status, 410);
    const rows = readFileSync(log, 'utf8').trim().split('\n').map(line => JSON.parse(line));
    assert.deepEqual(rows.map(r => [r.method, r.path, r.status]), [['GET', sunsetPath(MAR_10_2028), 200], ['GET', '/gone', 410]]);
    assert.equal(rows[0].sent.sunset, 'Fri, 10 Mar 2028 00:00:00 GMT');
  } finally {
    await vendor.close();
  }
});
