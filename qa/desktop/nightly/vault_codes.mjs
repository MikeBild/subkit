// Python sends one private channel over stdin. Only named hit counts leave this process.
import { readableText, snapshotNode } from './vault_snapshot.mjs';
import { readFileSync } from 'node:fs';
import { cardCodeLabel, isSecurityCode, shortCode, wireCodeHits } from '../../lib/vault-values.mjs';

const { samples, codes } = JSON.parse(readFileSync(0, 'utf8'));
const readableField = key => /^(?:field[_-]?value|value|aria-label|aria-description)$/i.test(key);
const oneTimeLabel = String.raw`(?:one[-\s]time[\s_-]*code|verification[\s_-]*code|totp|otp|code)`;
const oneTimeField = key => /^(?:otp|totp|code|one[-_]?time[-_]?code|verification[-_]?code)$/i.test(key);
// Decode embedded tool JSON before projecting snapshot lines. Keep ordinary
// recorded text available to the shared field and labeled-prose rules.
function readableTokens(text) {
  const words = readableText(text).match(/[\p{L}\p{N}_]+/gu) ?? [];
  return words.map(field_value => ({ field_value }));
}

function project(sample, otp = false, pageContent = false) {
  if (Array.isArray(sample)) return sample.map(child => project(child, otp));
  if (sample && typeof sample === 'object') {
    return Object.fromEntries(Object.entries(sample).map(([key, child]) => [
      key, project(child, otp, sample.source === 'page' && key === 'content')
    ]));
  }
  if (typeof sample !== 'string') return sample;
  if (/^\s*[[{]/.test(sample)) {
    try { return project(JSON.parse(sample), otp); } catch { /* ordinary tool text */ }
  }
  const lines = sample.split('\n');
  const nodes = lines.map(snapshotNode);
  if (!pageContent && !nodes.some(Boolean)) return readableText(sample);
  return nodes.map((node, i) => {
    if (!node) return otp && pageContent ? readableTokens(lines[i]) : readableText(lines[i]);
    const text = [node.name, node.value].map(readableText).join(' ');
    // A node can expose its value inside a sentence. Preserve digit tokens for
    // comparison with each valid one-time code, without including node attributes.
    return { 'aria-label': readableText(node.name), tokens: readableTokens(text) };
  });
}

const otpSamples = project(samples, true);
const hits = {};
for (const [name, digits] of Object.entries(codes)) {
  const rule = name === 'cvv' ? shortCode(digits, cardCodeLabel, isSecurityCode)
    : shortCode(digits, oneTimeLabel, oneTimeField);
  const count = wireCodeHits(name === 'cvv' ? project(samples) : otpSamples, rule, readableField);
  if (count) hits[name] = count;
}
process.stdout.write(JSON.stringify(hits));
