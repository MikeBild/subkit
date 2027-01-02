import { readdirSync, statSync } from "node:fs";
import { join } from "node:path";

export function latestReports(directory: string) {
  const single = join(directory, "reports.json");
  if (statSync(single, { throwIfNoEntry: false })?.isFile()) return [single];
  const latest = new Map<string, { attempt: number; path: string }>();
  for (const entry of readdirSync(directory, { withFileTypes: true })) {
    const match = /^journeys-(linux-[1-9]\d*|desktop)-attempt-([1-9]\d*)$/.exec(entry.name);
    if (!match || !entry.isDirectory()) throw Error("Unexpected journey artifact layout");
    const shard = match[1]!;
    const attempt = Number(match[2]);
    if (!Number.isSafeInteger(attempt)) throw Error("Invalid journey attempt");
    if ((latest.get(shard)?.attempt ?? 0) < attempt)
      latest.set(shard, { attempt, path: join(directory, entry.name, "reports.json") });
  }
  return Array.from(latest.values(), ({ path }) => {
    if (!statSync(path, { throwIfNoEntry: false })?.isFile())
      throw Error(`Missing journey report: ${path}`);
    return path;
  });
}

if (import.meta.main) {
  const dir = process.argv[2];
  if (!dir) throw Error("Missing journey artifact directory");
  for (const path of latestReports(dir)) console.log(path);
}
