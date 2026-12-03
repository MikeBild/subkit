import { openSync, closeSync, fstatSync, readSync } from "node:fs";
// Read a bounded tail. Keep event identifiers and numeric outcomes only.
export function inspectRuntime(file, since, until) {
  let fd;
  try {
    fd = openSync(file, "r");
  } catch (error) {
    if (error?.code === "ENOENT") return { available: false };
    throw error;
  }
  let text = "",
    truncated = false;
  try {
    const size = fstatSync(fd).size,
      len = Math.min(size, 4 * 1024 * 1024),
      buf = Buffer.alloc(len);
    readSync(fd, buf, 0, len, size - len);
    text = buf.toString();
    truncated = size > len;
    if (truncated) text = text.slice(text.indexOf("\n") + 1);
  } finally {
    closeSync(fd);
  }
  let records = 0,
    warnings = 0,
    errors = 0;
  const events = {},
    http = {},
    errorEvents = {};
  for (const line of text.split("\n")) {
    let ts = "",
      event = "",
      level = "",
      status = 0;
    if (line.startsWith("{")) {
      let j;
      try {
        j = JSON.parse(line);
      } catch {
        continue;
      }
      ts = j.ts ?? j.at;
      event = j.kind ?? j.event;
      level = j.level ?? "";
      status = Number(j.status) || 0;
    } else {
      const m = line.match(/^(\S+)\s+(INFO|WARN|ERROR|FATAL)\s+([\w.:-]+)/);
      if (!m) continue;
      [, ts, level, event] = m;
    }
    const time = Date.parse(ts);
    if (!Number.isFinite(time) || time < since || time > until) continue;
    records++;
    const name = /^[a-z][\w.:-]{0,75}$/i.test(event) ? event : "other";
    events[name] = (events[name] ?? 0) + 1;
    if (status >= 100 && status <= 599) http[status] = (http[status] ?? 0) + 1;
    if (
      /error|fatal/i.test(level) ||
      status >= 500 ||
      /(^|[.:_])(error|failed)($|[.:_])/.test(name)
    ) {
      errors++;
      errorEvents[name] = (errorEvents[name] ?? 0) + 1;
    } else if (/warn/i.test(level) || status >= 400) warnings++;
  }
  return {
    available: true,
    truncated,
    records,
    warnings,
    errors,
    http,
    errorEvents,
    events,
  };
}
