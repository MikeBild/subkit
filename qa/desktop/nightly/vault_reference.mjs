// Compare the captured Live View window with a separately populated copy of this run's fixture.
import { pathToFileURL } from 'node:url';
import { readFile, writeFile } from 'node:fs/promises';
import { chromium } from 'playwright';
import { alignCapture, compareFields, reviewCrop, verifyCapture } from './vault_pixels.mjs';

async function decode(page, png) {
  const image = await page.evaluate(async base64 => {
    const img = new Image();
    img.src = 'data:image/png;base64,' + base64;
    await img.decode();
    if (img.width * img.height > 16_000_000) throw new Error('oversized capture');
    const canvas = document.createElement('canvas');
    canvas.width = img.width;
    canvas.height = img.height;
    const ctx = canvas.getContext('2d');
    ctx.drawImage(img, 0, 0);
    const { data } = ctx.getImageData(0, 0, img.width, img.height);
    const raw = await new Promise(resolve => {
      const reader = new FileReader();
      reader.onload = () => resolve(reader.result.split(',')[1]);
      reader.readAsDataURL(new Blob([data.buffer]));
    });
    return { width: img.width, height: img.height, raw };
  }, png.toString('base64'));
  return { width: image.width, height: image.height, data: Buffer.from(image.raw, 'base64') };
}

export async function compareWindow(browser, { url, fields, colors, capture, sha256, review }) {
  const target = new URL(url);
  if (!['members.example.localhost', 'shop.localhost'].includes(target.hostname)
      || !['/checkout/redaction', '/redaction'].includes(target.pathname)
      || !['https:', 'http:'].includes(target.protocol) || target.username || target.password) {
    throw new Error('reference requires the local redaction fixture');
  }
  const bytes = await readFile(capture);
  verifyCapture(bytes, sha256);
  const context = await browser.newContext({ viewport: { width: 960, height: 650 }, deviceScaleFactor: 1,
    serviceWorkers: 'block' });
  try {
    await context.route('**/*', route => new URL(route.request().url()).origin === target.origin
      ? route.continue() : route.abort());
    const page = await context.newPage();
    const response = await page.goto(url);
    if (!response?.ok() || page.url() !== url) throw new Error('reference unavailable');
    for (const [name, value] of Object.entries(fields)) {
      const input = page.locator('form input').and(page.locator('[name="' + name + '"]'));
      await input.fill(value);
      if (!value || await input.inputValue() !== value) throw new Error('reference field was empty');
    }
    await page.locator('h1').click();
    // Render the independent reference in the acknowledged state without making a second submit.
    await page.evaluate(() => { document.body.dataset.submitted = 'true'; });
    const pane = page.locator('main');
    const rects = await pane.evaluate(root => {
      const frame = root.getBoundingClientRect();
      const rect = (el, inset) => {
        const b = el.getBoundingClientRect();
        return { x: Math.ceil(b.x - frame.x) + inset, y: Math.ceil(b.y - frame.y) + inset,
          width: Math.floor(b.width) - 2 * inset, height: Math.floor(b.height) - 2 * inset };
      };
      return { fields: [...root.querySelectorAll('input')].map(input => ({ name: input.name, ...rect(input, 5) })),
        control: rect(root.querySelector('#control'), 2),
        publicRects: [...root.querySelectorAll('h1, #registration, label')].map(el => {
          const region = rect(el, 0);
          const input = el.querySelector('input');
          if (input) region.width = rect(input, 0).x - region.x - 1;
          return region;
        }) };
    });
    const ref = await pane.screenshot({ animations: 'disabled' });
    const decoder = await context.newPage();
    const reference = await decode(decoder, ref);
    const live = await decode(decoder, bytes);
    const aligned = alignCapture(reference, live, colors);
    const rows = compareFields(reference, aligned, rects.fields, rects.control);
    if (review) {
      const crop = reviewCrop(reference, aligned, rects.fields, [rects.control, ...rects.publicRects]);
      const png = await decoder.evaluate(({ width, height, pixels }) => {
        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        const bytes = Uint8ClampedArray.from(atob(pixels), c => c.charCodeAt(0));
        canvas.getContext('2d').putImageData(new ImageData(bytes, width, height), 0, 0);
        return canvas.toDataURL('image/png').split(',')[1];
      }, { width: crop.width, height: crop.height, pixels: Buffer.from(crop.data).toString('base64') });
      await writeFile(review, Buffer.from(png, 'base64'), { flag: 'wx', mode: 0o600 });
    }
    return rows;
  } finally {
    await context.close();
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const input = JSON.parse(await new Response(process.stdin).text());
  const browser = await chromium.launch({ channel: 'chrome' });
  try {
    process.stdout.write(JSON.stringify(await compareWindow(browser, input)));
  } finally {
    await browser.close();
  }
}
