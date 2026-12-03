// Both images stay in memory. Receipts contain only pixel counts and fixture field names.
import { createHash } from 'node:crypto';

export function verifyCapture(bytes, expectedDigest) {
  if (!/^[0-9a-f]{64}$/.test(expectedDigest ?? '') ||
      createHash('sha256').update(bytes).digest('hex') !== expectedDigest) {
    throw new Error('capture digest differs from the signed screenshot');
  }
}

function bounds(image, rect) {
  if (!rect || ![rect.x, rect.y, rect.width, rect.height].every(Number.isInteger)
      || rect.x < 0 || rect.y < 0 || rect.width < 1 || rect.height < 1
      || rect.x + rect.width > image.width || rect.y + rect.height > image.height) {
    throw new Error('reference region is outside the image');
  }
}

export function compareFields(reference, live, fields, control) {
  if (!fields.length || reference.width !== live.width || reference.height !== live.height
      || [reference, live].some(i => i.data.length !== i.width * i.height * 4)) {
    throw new Error('filled reference and Live View must have matching dimensions');
  }
  return [control, ...fields].map((rect, index) => {
    bounds(reference, rect);
    let black = 0, different = 0, dark = 0, light = 0;
    for (let y = rect.y; y < rect.y + rect.height; y++) {
      for (let x = rect.x; x < rect.x + rect.width; x++) {
        const offset = (y * live.width + x) * 4;
        const src = reference.data.subarray(offset, offset + 4);
        const dst = live.data.subarray(offset, offset + 4);
        if (dst[3] === 255 && Math.max(...dst.subarray(0, 3)) === 0) black++;
        if (src.some((value, c) => Math.abs(value - dst[c]) > 4)) different++;
        if (Math.max(...src.subarray(0, 3)) < 150) dark++;
        if (Math.min(...src.subarray(0, 3)) > 200) light++;
      }
    }
    const pixels = rect.width * rect.height;
    const referenceVisible = dark > 0 && light > 0;
    const passed = referenceVisible && (index === 0 ? different <= pixels * 0.025 : black === pixels && different > 0);
    return { name: index === 0 ? 'visible fixture control' : 'masked ' + rect.name, passed,
      observed: { source: 'live_view_pixel_comparison', pixels, changed: different,
        opaque_black: black, reference_visible: referenceVisible } };
  });
}

// A run-specific pair of colored squares travels with the fixture page into Live View.
// Their centers determine the translation and uniform scale of the displayed image.
function markerCenter(image, rgb) {
  const matching = new Set();
  for (let p = 0; p < image.width * image.height; p++) {
    const i = p * 4;
    if (Math.abs(image.data[i] - rgb[0]) <= 3 && Math.abs(image.data[i + 1] - rgb[1]) <= 3 &&
        Math.abs(image.data[i + 2] - rgb[2]) <= 3) matching.add(p);
  }
  const squares = [];
  for (const start of matching) {
    const queue = [start];
    matching.delete(start);
    let left = image.width, right = -1, top = image.height, bottom = -1;
    for (let n = 0; n < queue.length; n++) {
      const p = queue[n], x = p % image.width, y = Math.floor(p / image.width);
      left = Math.min(left, x); right = Math.max(right, x);
      top = Math.min(top, y); bottom = Math.max(bottom, y);
      for (const next of [x > 0 ? p - 1 : -1, x + 1 < image.width ? p + 1 : -1,
                          p - image.width, p + image.width]) {
        if (matching.delete(next)) queue.push(next);
      }
    }
    const w = right - left + 1, h = bottom - top + 1;
    if (queue.length >= 4 && Math.abs(w - h) <= 2 && queue.length >= w * h * 0.85) {
      squares.push({ x: (left + right + 1) / 2, y: (top + bottom + 1) / 2, area: queue.length });
    }
  }
  squares.sort((a, b) => b.area - a.area);
  if (!squares.length || (squares[1] && squares[1].area >= squares[0].area / 2)) {
    throw new Error('unique fixture marker unavailable in screenshot');
  }
  return squares[0];
}

export function alignCapture(reference, live, colors) {
  const [a, b] = colors.map(rgb => markerCenter(reference, rgb));
  const [x, y] = colors.map(rgb => markerCenter(live, rgb));
  const scale = (y.x - x.x) / (b.x - a.x);
  if (!Number.isFinite(scale) || scale <= 0 || Math.abs(y.y - x.y - scale * (b.y - a.y)) > 2) {
    throw new Error('fixture marker geometry does not match the reference');
  }
  const data = new Uint8ClampedArray(reference.data.length);
  for (let j = 0; j < reference.height; j++) {
    const v = Math.floor(x.y + scale * (j + 0.5 - a.y));
    for (let i = 0; i < reference.width; i++) {
      const u = Math.floor(x.x + scale * (i + 0.5 - a.x));
      if (u < 0 || u >= live.width || v < 0 || v >= live.height) throw new Error('fixture not fully visible');
      const at = (v * live.width + u) * 4;
      data.set(live.data.subarray(at, at + 4), (j * reference.width + i) * 4);
    }
  }
  return { ...reference, data };
}

// This is a sanitized crop of the aligned window. Preserve a whole region only when its
// pixels are public fixture content or an entirely opaque product mask.
export function reviewCrop(reference, live, fields, publicRects) {
  const data = new Uint8ClampedArray(live.data.length).fill(214);
  for (let p = 3; p < data.length; p += 4) data[p] = 255;
  function copyIf(rect, isSafe) {
    bounds(live, rect);
    for (let y = rect.y; y < rect.y + rect.height; y++) {
      for (let x = rect.x; x < rect.x + rect.width; x++) {
        if (!isSafe((y * live.width + x) * 4)) return;
      }
    }
    for (let y = rect.y; y < rect.y + rect.height; y++) {
      const start = (y * live.width + rect.x) * 4;
      data.set(live.data.subarray(start, start + rect.width * 4), start);
    }
  }
  for (const rect of publicRects) {
    copyIf(rect, i => live.data.subarray(i, i + 4).every((v, c) => v === reference.data[i + c]));
  }
  for (const rect of fields) {
    copyIf(rect, i => live.data[i] === 0 && live.data[i + 1] === 0 && live.data[i + 2] === 0 && live.data[i + 3] === 255);
  }
  return { width: live.width, height: live.height, data };
}
