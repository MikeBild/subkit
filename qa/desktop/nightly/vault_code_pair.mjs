// Compare only observable values, using the same substitution decision as the vault masking journey.
import { readFileSync } from 'node:fs';
import { compareCodes } from '../../lib/security-code-oracle.mjs';
import { isCodeMetadata } from '../../lib/vault-values.mjs';
import { readableText, snapshotNode } from './vault_snapshot.mjs';

function readings(sample) {
  const out = [];
  function emit(path, text) {
    out.push({ key: JSON.stringify(path), location: 'recorded field', text: readableText(text) });
  }
  function protectedRecord(value) {
    const fields = ['ciphertext', 'iv', 'auth_tag'];
    return value.$sensitive === true && Object.keys(value).length === 4 &&
      fields.every(name => typeof value[name] === 'string' && value[name].length > 0 &&
        Buffer.from(value[name], 'base64').toString('base64') === value[name]);
  }
  function visit(value, path) {
    if (value === null || value === undefined) return;
    if (Array.isArray(value)) {
      value.forEach((child, i) => visit(child, [...path, i]));
    } else if (typeof value === 'object') {
      if (protectedRecord(value)) return emit(path, '[protected record]');
      for (const name of Object.keys(value).sort()) {
        const httpPath = name === 'path' && typeof value.method === 'string' &&
          typeof value.path === 'string' && value.path.startsWith('/');
        if (httpPath || !isCodeMetadata(name)) visit(value[name], [...path, name]);
      }
    } else if (typeof value === 'string') {
      if (/^\s*[[{]/.test(value)) {
        let decoded;
        try { decoded = JSON.parse(value); } catch { /* Plain recorded text. */ }
        if (decoded && typeof decoded === 'object') return visit(decoded, path);
      }
      const lines = value.split('\n');
      if (lines.some(line => snapshotNode(line))) {
        lines.forEach((line, i) => {
          const node = snapshotNode(line);
          if (!node) return emit([...path, i], line);
          // Ref and state attributes may change between independent browser commands.
          // Both the name and value can display the code and must be compared as data.
          emit([...path, i, node.role, 'name'], node.name);
          emit([...path, i, node.role, 'value'], node.value);
        });
      } else {
        emit(path, value);
      }
    } else if (typeof value === 'number') {
      emit(path, String(value));
    }
  }
  visit(sample, []);
  // A received metadata-only object is a comparable observation with zero readable fields.
  if (!out.length) emit(['empty projection'], '');
  return out;
}

const { captures, channels } = JSON.parse(readFileSync(0, 'utf8'));
const results = {};
for (const channel of channels) {
  const pair = captures.map(([code, samples]) => {
    let data = samples[channel];
    if (channel === 'engine_log' && typeof data === 'string') data = data.trim().split('\n');
    if (data === undefined || data === null) return null;
    return { code, readings: readings(data) };
  });
  const result = compareCodes(...pair);
  results[channel] = { status: result.status, captures: result.captures, compared: result.compared,
    hits: result.excerpts.length };
}
process.stdout.write(JSON.stringify(results));
