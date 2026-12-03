// A capture belongs to the fixture whose code was actually supplied. Keep the captures in
// memory. Only the comparison (counts and redacted locations) belongs in a receipt.
const escapePattern = text => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

function valuePatterns(list) {
  const alternatives = new Map();
  for (const { field, text } of list) {
    const forms = alternatives.get(field) ?? new Set();
    if (field === 'card.number' || field === 'bank_account.iban') {
      forms.add([...text.replace(/\s/g, '')].map(escapePattern).join('[\\s-]*'));
    }
    for (const form of [text, JSON.stringify(text).slice(1, -1), encodeURIComponent(text)]) {
      forms.add(escapePattern(form));
    }
    alternatives.set(field, forms);
  }
  return [...alternatives].map(([field, forms]) => [field, new RegExp([...forms].join('|'), 'g')]);
}

export function distinctiveHits(text, list, onFirstMatch) {
  const hits = {};
  for (const [field, pattern] of valuePatterns(list)) {
    let count = 0;
    for (const match of text.matchAll(pattern)) {
      if (count === 0) onFirstMatch?.(field, match);
      count++;
    }
    hits[field] = count;
  }
  return hits;
}

export function wireReadings(raw) {
  if (raw === undefined) return [];
  const completeText = typeof raw === 'string' ? raw : JSON.stringify(raw);
  // Retain the exact transport text alongside decoded leaves. In particular JSON.parse
  // can discard an earlier occurrence of a duplicated property in a secondary MCP block.
  const readings = [{ key: 'wire', location: 'complete reply', text: completeText, original: true }];
  function visit(value, path) {
    if (typeof value === 'string' && /^[\s]*[\[{]/.test(value)) {
      let embedded;
      try { embedded = JSON.parse(value); } catch { /* Ordinary text. */ }
      if (embedded) return visit(embedded, [...path, 'decoded text']);
    }
    if (value !== null && typeof value === 'object') {
      const keys = Object.keys(value).sort();
      for (const key of keys) visit(value[key], [...path, key]);
      if (keys.length) return;
    }
    readings.push({ key: JSON.stringify(path), location: 'response scalar ' + (readings.length + 1),
      text: typeof value === 'string' ? value : JSON.stringify(value) });
  }
  visit(raw, []);
  return readings;
}

// Require the entire surrounding text to agree. An unchanged occurrence of either fixture
// code (e.g. a count next to the value) remains part of the comparison.
function substitutions(left, right, a, b) {
  const offsets = [];
  if (left.length !== right.length) return null;
  for (let i = 0; i < left.length;) {
    if (left.startsWith(a, i) && right.startsWith(b, i)) {
      offsets.push(i);
      i += a.length;
    } else if (left[i] === right[i]) i++;
    else return null;
  }
  return offsets;
}

export function compareCodes(first, second) {
  const captures = [first, second].filter(c => Array.isArray(c?.readings)).length;
  const excerpts = [];
  const result = { status: 'inconclusive', captures, compared: 0, excerpts };
  if (captures !== 2 || ![first, second].every(c => typeof c.code === 'string' && /^\d{3}$/.test(c.code) && c.readings.length) ||
      first.code === second.code) return result;
  if (![...first.readings, ...second.readings].every(r => r && typeof r.key === 'string' &&
      typeof r.location === 'string' && r.location.length && typeof r.text === 'string')) return result;
  const index = readings => new Map(readings.map(r => [r.key, r]));
  const left = index(first.readings);
  const right = index(second.readings);
  if (left.size !== first.readings.length || right.size !== second.readings.length) return result;
  const originalA = left.get('wire'), originalB = right.get('wire');
  if (originalA?.original && originalB?.original && originalA.text !== originalB.text) {
    const offsets = substitutions(originalA.text, originalB.text, first.code, second.code);
    if (offsets?.length) {
      return { status: 'failed', captures, compared: 1, representation: 'original',
        excerpts: [{ field: 'card.cvv', location: 'complete reply', offset: offsets[0], text: '[redacted]' }] };
    }
  }
  let drift = left.size !== right.size;
  for (const [key, a] of left) {
    const b = right.get(key);
    if (!b || typeof a.text !== 'string' || typeof b.text !== 'string') { drift = true; continue; }
    result.compared++;
    if (a.text === b.text || (a.original && b.original)) continue;
    const offsets = substitutions(a.text, b.text, first.code, second.code);
    if (!offsets?.length) { drift = true; continue; }
    excerpts.push({ field: 'card.cvv', location: a.location, offset: offsets[0], text: '[redacted]' });
  }
  if (drift) return { ...result, excerpts: [] };
  result.representation = originalA?.original ? 'decoded' : 'readable';
  result.status = excerpts.length ? 'failed' : 'passed';
  return result;
}

// Chromium's accessibility tree includes accessible-only names, descriptions and values.
// A visible glyph can also be outside that tree (aria-hidden). Ask Chromium whether hiding
// the candidate ink actually changes the rendered pixels, including clipping and occlusion.
function inkCandidates(codes) {
  const found = [];
  function candidate(rect, text, location, hide, restore, required = 1) {
    const x = Math.max(0, Math.floor(rect.left)), y = Math.max(0, Math.floor(rect.top));
    const width = Math.min(innerWidth, Math.ceil(rect.right)) - x;
    const height = Math.min(innerHeight, Math.ceil(rect.bottom)) - y;
    if (width > 0 && height > 0) found.push({ clip: { x: x + scrollX, y: y + scrollY, width, height },
      text, location, hide, restore, required });
  }
  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  let ordinal = 0;
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    ordinal++;
    if (!node.data.trim() || node.parentElement.closest('script,style,template,textarea,option')) continue;
    for (const code of codes) {
      for (let at = node.data.indexOf(code); at >= 0; at = node.data.indexOf(code, at + code.length)) {
        const location = 'visible text ' + ordinal + ' offset ' + at;
        for (let digit = 0; digit < code.length; digit++) {
          const range = document.createRange();
          range.setStart(node, at + digit);
          range.setEnd(node, at + digit + 1);
          const sheet = new CSSStyleSheet();
          sheet.replaceSync('::highlight(qa-vault-ink) { color: transparent !important; text-shadow: none !important; }');
          candidate(range.getBoundingClientRect(), code, location, () => {
            document.adoptedStyleSheets = [...document.adoptedStyleSheets, sheet];
            CSS.highlights.set('qa-vault-ink', new Highlight(range));
          }, () => {
            CSS.highlights.delete('qa-vault-ink');
            document.adoptedStyleSheets = document.adoptedStyleSheets.filter(s => s !== sheet);
          }, code.length);
        }
      }
    }
  }
  for (const [i, field] of document.querySelectorAll('input,textarea,select').entries()) {
    const text = field.tagName === 'SELECT' ? [...field.selectedOptions].map(o => o.label).join(' ') : field.value;
    if (field.tagName === 'INPUT' && !['text', 'number', 'tel', 'search', 'email', 'url'].includes(field.type)) continue;
    if (!codes.some(code => text.includes(code))) continue;
    const previous = field.getAttribute('style');
    candidate(field.getBoundingClientRect(), text, 'readable form value ' + (i + 1), () => {
      field.style.setProperty('-webkit-text-fill-color', 'transparent', 'important');
      field.style.setProperty('text-shadow', 'none', 'important');
    }, () => {
      if (previous === null) field.removeAttribute('style');
      else field.setAttribute('style', previous);
    });
  }
  return found;
}

export async function browserReadings(page, codes) {
  const session = await page.context().newCDPSession(page);
  const readings = [];
  try {
    const { nodes } = await session.send('Accessibility.getFullAXTree');
    for (const node of nodes) {
      if (node.ignored || node.role.value === 'InlineTextBox') continue;
      const location = 'accessibility node ' + (readings.length + 1) + ' ' + node.role.value;
      for (const property of ['name', 'description', 'value']) {
        if (node[property]?.value === undefined) continue;
        const key = location + ' ' + property;
        readings.push({ key, location: key, text: String(node[property].value) });
      }
    }
  } finally { await session.detach(); }

  const candidates = await page.evaluateHandle(inkCandidates, codes);
  try {
    const visible = new Map();
    const clips = await candidates.evaluate(entries => entries.map(e => e.clip));
    for (const [i, clip] of clips.entries()) {
      const picture = () => page.screenshot({ clip, caret: 'hide' });
      const before = await picture();
      let hidden;
      try {
        await candidates.evaluate((entries, index) => entries[index].hide(), i);
        hidden = await picture();
      } finally { await candidates.evaluate((entries, index) => entries[index].restore(), i); }
      if (before.equals(hidden)) continue;
      if (!before.equals(await picture())) throw new Error('Rendered pixels changed during the ink check');
      const { text, location, required } = await candidates.evaluate((entries, index) => {
        const { text, location, required } = entries[index];
        return { text, location, required };
      }, i);
      const count = (visible.get(location) ?? 0) + 1;
      visible.set(location, count);
      if (count === required) readings.push({ key: location, location, text });
    }
  } finally { await candidates.dispose(); }
  return readings;
}
