// Masked reads only. Keep field names and hit counts for each observation. Never retain page HTML,
// response bodies, control values or unmasked fields in the receipt.
import { cardCodeLabel, isSecurityCode, needles, replyFields, resultTexts, shortCode, wireCodeHits } from '../../lib/vault-values.mjs';

const privateKeys = new Set(['value', 'values', 'token', 'username', 'password', 'totp_seed', 'number', 'iban', 'bic', 'holder',
  'full_name', 'birth_date', 'document_number', 'line1', 'line2', 'postal_code', 'phone', 'email', 'text']);

export function valueKeys(payload) {
  const found = new Set();
  for (const [key] of replyFields(payload)) if (privateKeys.has(key) || isSecurityCode(key)) found.add(key);
  return [...found].sort();
}

export function storedNeedles(data) {
  const item = kind => data.items.find(entry => entry.kind === kind);
  return [...needles(data),
    { field: 'login.username', text: item('login').username },
    { field: 'card.holder', text: item('card').value.holder },
    { field: 'bank_account.holder', text: item('bank_account').value.holder },
    { field: 'bank_account.bic', text: item('bank_account').value.bic },
    { field: 'identity.full_name', text: item('identity').value.full_name },
    { field: 'address.email', text: item('address').value.email },
    { field: 'address.postal_code', text: item('address').value.postal_code },
  ];
}

export const CVV_CONTROL = '123'; // A scanner control only. Never send a CVV with a vault save.
const cardCode = shortCode(CVV_CONTROL, cardCodeLabel, isSecurityCode);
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

function scanValues(text, patterns, onFirstMatch) {
  const hits = {};
  for (const [field, pattern] of patterns) {
    let count = 0;
    for (const match of text.matchAll(pattern)) {
      if (count === 0) onFirstMatch?.(field, match);
      count++;
    }
    hits[field] = count;
  }
  return hits;
}

function parse(text) {
  try { return JSON.parse(text); } catch { return null; }
}

function replyHits(text, payload, list) {
  return { ...scanValues(text, valuePatterns(list)), 'card.cvv': wireCodeHits(payload, cardCode) };
}

export function maskedHits(text, list) {
  return replyHits(text, parse(text) ?? text, list);
}

export function scanHttp(raw, list) {
  const decoded = parse(raw);
  return { hits: replyHits(raw + '\n' + JSON.stringify(decoded), decoded ?? raw, list), fields: valueKeys(decoded) };
}

export function scanMcp(reply, list) {
  const raw = typeof reply === 'string' ? reply : JSON.stringify(reply);
  const decoded = typeof reply === 'string' ? parse(raw) : reply;
  const result = decoded?.jsonrpc ? decoded.result : decoded;
  const { content, ...envelope } = result ?? {};
  const payloads = [envelope];
  for (const block of Array.isArray(content) ? content : []) {
    if (block?.type === 'text') {
      const { text, ...rest } = block;
      payloads.push(rest, parse(text)); // "text" on the transport block is its payload, not a note field.
    } else payloads.push(block);
  }
  const texts = [raw, JSON.stringify(decoded), ...resultTexts(result), ...payloads.map(value => JSON.stringify(value))];
  return { hits: replyHits(texts.join('\n'), decoded ?? raw, list), fields: valueKeys(payloads) };
}

function domSources() {
  // innerText can include fully transparent content. Read text boxes with rendered area and
  // visible ancestors, preserving adjoining inline fragments of the same label.
  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  const range = document.createRange();
  const fragments = [];
  let previous;
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    let box = node.parentElement;
    if (box.closest('script,style,template')) continue;
    while (box && getComputedStyle(box).display === 'contents') box = box.parentElement;
    if (!box?.checkVisibility({ visibilityProperty: true, opacityProperty: true })) continue;
    range.selectNodeContents(node);
    const rects = [...range.getClientRects()].filter(rect => rect.width > 0 && rect.height > 0);
    if (!rects.length) continue;
    const first = rects[0];
    if (previous && (Math.abs(previous.right - first.left) > 1 || previous.bottom <= first.top)) fragments.push(' ');
    fragments.push(node.data);
    previous = rects.at(-1);
  }
  const sources = [
    { kind: 'text', location: 'rendered text in document.body', text: fragments.join('') },
    { kind: 'raw', location: 'document.body.innerText', text: document.body.innerText },
    { kind: 'raw', location: 'document.body.textContent', text: document.body.textContent },
    { kind: 'raw', location: 'document.documentElement.outerHTML', text: document.documentElement.outerHTML },
  ];
  for (const [i, field] of document.querySelectorAll('input,textarea,select').entries()) {
    const readable = ['textarea', 'text', 'number', 'tel', 'search', 'email', 'url', 'password'].includes(field.type) &&
      field.checkVisibility({ visibilityProperty: true, opacityProperty: true });
    sources.push({ kind: readable ? 'value' : 'raw', location: 'form control ' + (i + 1) + ' value', text: field.value });
  }
  return sources;
}

// Chromium resolves aria-labelledby/aria-describedby, native labels, and ignored nodes.
// A name derived from ordinary text (for instance a count) still needs an explicit code label.
export async function readDom(page) {
  const sources = await page.evaluate(domSources);
  const session = await page.context().newCDPSession(page);
  try {
    const { nodes } = await session.send('Accessibility.getFullAXTree');
    for (const [i, node] of nodes.entries()) {
      if (node.ignored) continue;
      if (['textbox', 'searchbox', 'spinbutton', 'combobox', 'slider'].includes(node.role.value) && node.value) {
        sources.push({ kind: 'value', location: 'accessibility node ' + (i + 1) + ' value', text: String(node.value.value) });
      }
      for (const key of ['name', 'description']) {
        const property = node[key];
        if (!property?.value) continue;
        const explicit = key === 'description' || property.sources?.some(source =>
          !source.superseded && !source.invalid && source.value && ['attribute', 'relatedElement'].includes(source.type));
        sources.push({ kind: explicit ? 'value' : 'text', location: 'accessibility node ' + (i + 1) + ' ' + key,
          text: property.value });
      }
    }
  } finally {
    await session.detach();
  }
  return sources;
}

export function scanDom(sources, list) {
  const parts = typeof sources === 'string' ? [{ kind: 'text', location: 'document.body.innerText', text: sources }] : sources;
  const patterns = valuePatterns(list);
  const hits = { 'card.cvv': 0 };
  const excerpts = new Map();
  for (const { kind, location, text } of parts) {
    const readable = kind === 'text' || kind === 'value';
    const code = kind === 'value' ? cardCode.readable : cardCode.labeled;
    const counts = scanValues(text, readable ? [...patterns, ['card.cvv', code]] : patterns, (field, match) => {
      // Keep only the matched label and its delimiter. Adjacent DOM text can contain other secrets.
      if (!excerpts.has(field)) excerpts.set(field, {
        field, location, offset: match.index, text: (match[1] ?? '') + '[redacted]',
      });
    });
    for (const [field, count] of Object.entries(counts)) hits[field] = (hits[field] ?? 0) + count;
  }
  return { hits, fields: [], excerpts: [...excerpts.values()] };
}

export function sumHits(samples, list) {
  const totals = maskedHits('', list);
  for (const { hits } of samples) for (const field of Object.keys(totals)) totals[field] += hits[field];
  return totals;
}
