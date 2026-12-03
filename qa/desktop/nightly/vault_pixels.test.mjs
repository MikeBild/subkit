import assert from 'node:assert/strict';
import test from 'node:test';
import { compareFields } from './vault_pixels.mjs';

const field = { name: 'number', x: 7, y: 6, width: 6, height: 3 };
const control = { x: 1, y: 1, width: 5, height: 3 };
function raster() {
  const data = new Uint8ClampedArray(16 * 12 * 4).fill(255);
  for (const [x, y] of [[2, 2], [3, 2], [8, 7], [9, 7]]) {
    data.fill(36, (y * 16 + x) * 4, (y * 16 + x) * 4 + 3);
  }
  return { width: 16, height: 12, data };
}
function masked() {
  const image = raster();
  for (let y = 6; y < 9; y++) {
    for (let x = 7; x < 13; x++) image.data.fill(0, (y * 16 + x) * 4, (y * 16 + x) * 4 + 3);
  }
  return image;
}
test('AC-9 measures the filled region against visible reference glyphs and an unchanged control', () => {
  const rows = compareFields(raster(), masked(), [field], control);
  assert.ok(rows.every(r => r.passed));
  assert.equal(rows.at(-1).observed.pixels, 18);
  assert.ok(compareFields(raster(), raster(), [field], control).some(r => !r.passed));
  const partial = masked();
  partial.data[(7 * 16 + 8) * 4] = 90;
  assert.ok(compareFields(raster(), partial, [field], control).some(r => !r.passed));
});
test('AC-9 rejects an all-black page, empty reference, empty region or wrong dimensions', () => {
  const black = masked();
  black.data.fill(0);
  assert.ok(compareFields(raster(), black, [field], control).some(r => !r.passed));
  const blank = raster();
  blank.data.fill(255);
  assert.ok(compareFields(blank, masked(), [field], control).some(r => !r.passed));
  for (const fields of [[], [{ ...field, width: 0 }], [{ ...field, x: 19 }]]) {
    assert.throws(() => compareFields(raster(), masked(), fields, control));
  }
  assert.throws(() => compareFields(raster(), { ...masked(), width: 15 }, [field], control));
});

test('a translated/scaled window is sampled only at the two matching fixture markers', async () => {
  const { alignCapture } = await import('./vault_pixels.mjs');
  assert.equal(typeof alignCapture, 'function');
  const base = masked();
  function block(image, x0, y0, rgb) {
    for (let y = y0; y < y0 + 2; y++) for (let x = x0; x < x0 + 2; x++) {
      image.data.set([...rgb, 255], (y * image.width + x) * 4);
    }
  }
  const colors = [[43, 139, 175], [181, 66, 145]];
  block(base, 0, 9, colors[0]); block(base, 12, 9, colors[1]);
  const captured = { width: 38, height: 30, data: new Uint8ClampedArray(38 * 30 * 4) };
  for (let y = 0; y < 24; y++) for (let x = 0; x < 32; x++) {
    const src = (Math.floor(y / 2) * 16 + Math.floor(x / 2)) * 4;
    captured.data.set(base.data.subarray(src, src + 4), ((y + 2) * 38 + x + 3) * 4);
  }
  // Color antialiasing elsewhere in the window can match one marker pixel.
  captured.data.set([...colors[0], 255], 0);
  assert.deepEqual(alignCapture(base, captured, colors).data, base.data);
  block(base, 0, 9, [0, 0, 0]);
  assert.throws(() => alignCapture(base, captured, colors));
});

test('the shareable crop keeps only verified black fields and public reference regions', async () => {
  const { reviewCrop } = await import('./vault_pixels.mjs');
  const ref = raster();
  const good = masked();
  const unexpected = { x: 0, y: 8, width: 2, height: 2 };
  good.data[8 * 16 * 4] = 99;
  const crop = reviewCrop(ref, good, [field], [control, unexpected]);
  const px = (img, x, y) => [...img.data.subarray((y * img.width + x) * 4, (y * img.width + x) * 4 + 4)];
  assert.deepEqual(px(crop, 8, 7), [0, 0, 0, 255]);
  assert.deepEqual(px(crop, 2, 2), px(ref, 2, 2));
  assert.deepEqual(px(crop, 0, 8), px(crop, 0, 0));
  assert.deepEqual(px(crop, 1, 8), px(crop, 0, 0));
  const leaking = reviewCrop(ref, ref, [field], [control]);
  assert.deepEqual(px(leaking, 8, 7), px(leaking, 0, 0));
  assert.deepEqual(px(leaking, 10, 8), px(leaking, 0, 0));
});

test('AC-9 rejects an earlier capture before comparing masks', async () => {
  const { verifyCapture } = await import('./vault_pixels.mjs');
  const { createHash } = await import('node:crypto');
  const latest = Buffer.from('command-specific capture');
  const sha256 = createHash('sha256').update(latest).digest('hex');
  assert.throws(() => verifyCapture(Buffer.from('older capture'), sha256), /digest/);
  assert.throws(() => verifyCapture(latest, undefined), /digest/);
  assert.doesNotThrow(() => verifyCapture(latest, sha256));
});
