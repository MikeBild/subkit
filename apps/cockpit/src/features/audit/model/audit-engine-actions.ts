import { readFileSync } from "node:fs";
import { resolve } from "node:path";

export function engineAuditActions(): string[] {
  const path = resolve(import.meta.dir, "../../../../../engine/src/audit/types.ts");
  const source = readFileSync(path, "utf8");
  const start = source.indexOf("export const AuditAction");
  const body = source.slice(start, source.indexOf("} as const", start));
  return [...body.matchAll(/^\s+[A-Z0-9_]+:\s*"([a-z0-9_.:-]+)"/gm)]
    .map((match) => match[1] ?? "")
    .sort();
}
