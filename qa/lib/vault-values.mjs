// QA-13: synthetic vault test data ("Safety and test data" of the spec) and a value scanner that
// reports hit counts per field name, never the value itself. Pure apart from nothing.
//
// Expected masked summaries: reference-vault.en.md L86-L95 at the pinned commit (card
// "Visa •••• 4242, 12/2030", bank account last four IBAN characters and country, address city and
// country, note nothing, login first two characters of the username and whether a key is stored).

import { createHmac } from 'node:crypto';

export const TEST_CARD = '4242 4242 4242 4242';
export const TEST_IBAN = 'DE89 3704 0044 0532 0130 00';
export const TEST_BIC = 'COBADEFFXXX';
export const RFC6238_BASE32 = 'GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ';
/** The RFC 6238 test key in ASCII (its base32 form is RFC6238_BASE32). */
export const RFC6238_SECRET = '12345678901234567890';

/** The time-based one-time code of `secret` at `timeMs` (RFC 6238: HMAC-SHA1, 30 s steps, 6 digits). */
export function totp(timeMs, { secret = RFC6238_SECRET, step = 30, digits = 6 } = {}) {
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(Math.floor(timeMs / 1000 / step)));
  const mac = createHmac('sha1', Buffer.from(secret, 'ascii')).update(counter).digest();
  const offset = mac[mac.length - 1] & 0xf;
  const code = (mac.readUInt32BE(offset) & 0x7fffffff) % 10 ** digits;
  return String(code).padStart(digits, '0');
}

/** The six personal items of AC-1. `suffix` keeps names unique per run; the secrets are per run too. */
export function testData({ suffix, password, documentNumber, note, street = 'Musterweg ' + suffix + ' 7' }) {
  const items = [
    { kind: 'login', name: 'qa-login-' + suffix, scope: 'person', username: 'erika.' + suffix + '@example.com',
      password, totp_seed: RFC6238_BASE32, origins: ['https://members.example.com', 'https://shop.example.com'] },
    { kind: 'card', name: 'qa-card-' + suffix, scope: 'person',
      value: { number: TEST_CARD, exp_month: 12, exp_year: 2030, holder: 'Erika Mustermann' } },
    { kind: 'bank_account', name: 'qa-bank-' + suffix, scope: 'person',
      value: { iban: TEST_IBAN, bic: TEST_BIC, holder: 'Erika Mustermann' } },
    { kind: 'identity', name: 'qa-identity-' + suffix, scope: 'person',
      value: { full_name: 'Erika Mustermann', birth_date: '1964-08-12', document_type: 'passport',
        document_number: documentNumber, nationality: 'DE' } },
    { kind: 'address', name: 'qa-address-' + suffix, scope: 'person',
      value: { name: 'Erika Mustermann', line1: street, postal_code: '10115', city: 'Berlin', country: 'DE',
        email: 'erika.' + suffix + '@example.com' } },
    { kind: 'note', name: 'qa-note-' + suffix, scope: 'person', value: { text: note } },
  ];
  return { suffix, items };
}

const byKind = (data, kind) => data.items.find(item => item.kind === kind);

/** Every stored value of AC-1 as named needles (PAN and IBAN also in their compact form). */
export function needles(data) {
  const card = byKind(data, 'card').value.number;
  const iban = byKind(data, 'bank_account').value.iban;
  const login = byKind(data, 'login');
  const identity = byKind(data, 'identity').value;
  return [
    { field: 'card.number', text: card }, { field: 'card.number', text: card.replace(/\s/g, '') },
    { field: 'bank_account.iban', text: iban }, { field: 'bank_account.iban', text: iban.replace(/\s/g, '') },
    { field: 'login.password', text: login.password },
    { field: 'login.totp_seed', text: login.totp_seed },
    { field: 'identity.document_number', text: identity.document_number },
    { field: 'identity.birth_date', text: identity.birth_date },
    { field: 'note.text', text: byKind(data, 'note').value.text },
    { field: 'address.line1', text: byKind(data, 'address').value.line1 },
  ];
}

const forms = text => [...new Set([text, JSON.stringify(text).slice(1, -1), encodeURIComponent(text)])];

function occurrences(haystack, needle) {
  let count = 0;
  for (let at = haystack.indexOf(needle); at !== -1; at = haystack.indexOf(needle, at + needle.length)) count++;
  return count;
}

/** Hit counts per field name in `text` (raw, JSON-escaped and URL-encoded forms). */
export function countHits(text, list) {
  const hits = Object.fromEntries(list.map(n => [n.field, 0]));
  for (const { field, text: value } of list) {
    for (const form of forms(value)) hits[field] += occurrences(text, form);
  }
  return hits;
}

/** Visit fields inside JSON objects and arrays without retaining their values in evidence. */
export function* replyFields(value) {
  if (!value || typeof value !== 'object') return;
  for (const entry of Object.entries(value)) {
    yield entry;
    yield* replyFields(entry[1]);
  }
}

export const isSecurityCode = key => /^(?:cvv2?|cvc2?|csc|security[_-]?code)$/i.test(key);

// Short fixture codes need a readable value, an explicit label, or a security-code field.
export const cardCodeLabel = String.raw`(?:cv[vc]2?|csc|security[\s_-]*code)`;

export function shortCode(digits, label, field) {
  if (!/^\d+$/.test(digits)) throw new TypeError('Expected a numeric fixture code');
  const prefix = String.raw`(?<![\p{L}\p{N}_])(${label}(?:\s+is\b)?[\s\p{P}\p{Sm}]*?)`;
  const labeled = new RegExp(prefix + digits + String.raw`(?!\w|\.\d)`, 'giu');
  const readable = new RegExp(labeled.source + '|^\\s*' + digits + '\\s*$', labeled.flags);
  return { digits, field, labeled, readable };
}

const metadata = /^(?:id|class(?:_name)?|style|css|script|layout|geometry|view_box|bounds|rect|width|height|path|d|coordinates|timestamp|count|counter|ts|at)$|(?:_ids?|_at|_timestamp|_count|_counter)$|^(?:data-|--)/i;

export function isCodeMetadata(name) {
  const column = name.replace(/([a-z0-9])([A-Z])/g, '$1_$2');
  return metadata.test(column) || /(?:^|_)refs?$|(?:_ms|_bytes)$|^(?:duration|sequence|index)$/i.test(column);
}

export function wireCodeHits(value, rule, readableField = () => false, key = '') {
  if (typeof value === 'string') {
    if (/^\s*(?:\[|\{)/.test(value)) {
      try {
        value = JSON.parse(value);
      } catch {
        // A plain message can start with a bracket.
      }
    }
  }
  if (typeof value === 'number' || typeof value === 'string') {
    if (rule.field(key.replace(/\s/g, '')) && String(value).trim() === rule.digits) return 1;
    const pattern = readableField(key) ? rule.readable : rule.labeled;
    return [...String(value).matchAll(pattern)].length;
  }
  if (!value || typeof value !== 'object') return 0;
  let count = 0;
  for (const [name, child] of Object.entries(value)) {
    if (!isCodeMetadata(name)) count += wireCodeHits(child, rule, readableField, name);
  }
  return count;
}

/** Every text a scanner must see in one MCP tool result: the whole result (structured content and
 * all content items) plus each text item on its own, so a value in either representation counts. */
export function resultTexts(result) {
  const blocks = Array.isArray(result?.content) ? result.content : [];
  const texts = blocks.filter(item => typeof item?.text === 'string').map(item => item.text);
  return [JSON.stringify(result ?? null), ...texts];
}

/** The field names a complete scan must report: one per needle field, in needle order. */
export const requiredFields = list => [...new Set(list.map(n => n.field))];

/** Why a scan cannot vouch for zero hits: fields it did not report, or (for the input control) did not find. */
export function scanGaps(hits, fields, { mustHit = false } = {}) {
  return fields.filter(field => typeof hits?.[field] !== 'number' || (mustHit && hits[field] === 0));
}

export const totalHits = hits => Object.values(hits).reduce((sum, n) => sum + n, 0);

/** The masked summary per kind (RV#L86-L95; field names VaultItemMetadata, api/operations/vault.ts).
 * Identity: "a short label" – checked by isShortLabel, not by a fixed string. */
export function expectedMetadata(data) {
  const login = byKind(data, 'login');
  const card = byKind(data, 'card').value;
  const iban = byKind(data, 'bank_account').value.iban.replace(/\s/g, '');
  const address = byKind(data, 'address').value;
  return {
    login: { username_hint: login.username.slice(0, 2) + '…', has_totp: true },
    card: { brand: 'visa', last4: card.number.slice(-4), exp_month: card.exp_month, exp_year: card.exp_year },
    bank_account: { iban_last4: iban.slice(-4), country: iban.slice(0, 2) },
    identity: 'short-label',
    address: { city: address.city, country: address.country },
    note: {},
  };
}

/** A short label: a non-empty `label_hint`, shorter than the full name and without the family name. */
export function isShortLabel(metadata, fullName) {
  const label = metadata?.label_hint;
  const keys = Object.keys(metadata ?? {});
  return keys.length === 1 && typeof label === 'string' && label.trim() !== '' && label.length < fullName.length &&
    !fullName.split(/\s+/).some(part => part.length > 2 && label.includes(part));
}

/** A refused save as evidence: the status and whether the body's message holds the documented text.
 * `exact`: the message must be the documented sentence and nothing else (no prefix, no suffix). */
export function refusal(status, body, text, { exact = false } = {}) {
  const messages = [body?.message, body?.error].filter(v => typeof v === 'string');
  const message = exact ? messages.some(m => m.trim() === text) : messages.join(' ').includes(text);
  return { status, message };
}

/** Occurrences of each item name in a text (for example a database dump); names are unique per run. */
export function nameHits(text, names) {
  return Object.fromEntries(names.map(name => [name, text.split(name).length - 1]));
}
