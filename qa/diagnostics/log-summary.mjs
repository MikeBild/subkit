export function analyze(lines, source) {
  let warnings = 0,
    errors = 0;
  const ids = new Set(),
    events = new Map();
  for (const line of lines) {
    if (!line.trim()) continue;
    if (/\b(error|fatal|exception)\b/i.test(line)) errors++;
    else if (/\bwarn(ing)?\b/i.test(line)) warnings++;
    let obj;
    try {
      obj = JSON.parse(line);
    } catch {
      continue;
    }
    const event = obj.event ?? obj.action ?? obj.kind;
    if (typeof event === "string" && /^[a-z0-9_.:-]{1,90}$/i.test(event))
      events.set(event, (events.get(event) ?? 0) + 1);
    const id = obj.trace_id ?? obj.traceId;
    if (typeof id === "string" && /^[a-f0-9-]{16,40}$/i.test(id)) ids.add(id);
  }
  return {
    source,
    lines: lines.filter((x) => x.trim()).length,
    warnings,
    errors,
    events: Object.fromEntries(events),
    traceIds: [...ids],
  };
}
