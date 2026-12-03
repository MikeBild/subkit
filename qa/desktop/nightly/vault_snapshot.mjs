// Playwright's AI snapshot is a sequence of indented accessibility nodes. Parse the
// header before reading its scalar. Bracketed attributes describe the node itself.
function scalar(text) {
  if (text.startsWith('"')) {
    try { return JSON.parse(text); } catch { return text; }
  }
  if (text.startsWith("'") && text.endsWith("'")) return text.slice(1, -1).replaceAll("''", "'");
  return text;
}

export function snapshotNode(line) {
  const property = /^\s*- \/url:\s*(.*)$/.exec(line);
  if (property) return { role: '/url', name: '', value: scalar(property[1]) };
  const element = /^\s*- ([a-z][a-z0-9_-]*)\b/.exec(line);
  if (!element) return null;
  let tail = line.slice(element[0].length).trim();
  let name = '';
  if (tail.startsWith('"')) {
    const quoted = /^"(?:\\.|[^"\\])*"/.exec(tail);
    if (!quoted) return null;
    name = scalar(quoted[0]);
    tail = tail.slice(quoted[0].length).trimStart();
  }
  while (tail.startsWith('[')) {
    const end = tail.indexOf(']');
    if (end < 0) return null;
    tail = tail.slice(end + 1).trimStart();
  }
  if (tail && !tail.startsWith(':')) return null;
  return { role: element[1], name, value: tail ? scalar(tail.slice(1).trim()) : '' };
}

// These identifiers can also be embedded in ordinary displayed sentences. Preserve the
// rest of the sentence for comparison, including any separate readable digits.
export function readableText(text) {
  return text
    .replace(/\b\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:?\d{2})?\b/gi, '[time]')
    .replace(/\b[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}\b/gi, '[id]')
    .replace(/\bref=e\d+\b/g, '[ref]');
}
