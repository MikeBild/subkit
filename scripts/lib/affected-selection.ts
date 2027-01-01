import path from "node:path/posix";
import { referencesSource } from "../../apps/engine/scripts/audit/import-graph.ts";

// These two consumers must agree on the same delivery schedule.
export const DELIVERY_TESTS: readonly string[] = [
  "apps/engine/src/http/routes/cockpit-events.test.ts",
  "apps/engine/src/notifications/cockpit-push-attention.test.ts",
];

const SCAN = /readdirSync|globSync|new Glob|readdir\(/;

export function scansRepository(testText: string): boolean {
  return SCAN.test(testText);
}

export interface Manifest {
  path: string;
  text: string;
}

const SHA256 = /^[0-9a-f]{64}$/;
const QUOTED_SHA256 = /"[0-9a-f]{64}"/;

function parseJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}

// The names a manifest records next to a SHA-256: the string values of the same object,
// the key of the hash and the key of the object that holds it.
function pinnedNames(value: unknown, key: string | null, out: Set<string>): void {
  if (Array.isArray(value)) {
    for (const item of value) pinnedNames(item, null, out);
    return;
  }
  if (value === null || typeof value !== "object") return;
  const entries = Object.entries(value);
  const hashes = entries.filter(([, v]) => typeof v === "string" && SHA256.test(v));
  if (hashes.length > 0) {
    if (key !== null) out.add(key);
    for (const [name] of hashes) out.add(name);
    for (const [, v] of entries) if (typeof v === "string") out.add(v);
  }
  for (const [name, v] of entries) pinnedNames(v, name, out);
}

export function manifestsPinning(
  changed: readonly string[],
  manifests: readonly Manifest[],
): string[] {
  return manifests
    .filter(({ path: manifest, text }) => {
      if (!QUOTED_SHA256.test(text)) return false;
      const names = new Set<string>();
      pinnedNames(parseJson(text), null, names);
      const dir = path.dirname(manifest);
      return changed.some((file) => names.has(file) || names.has(path.relative(dir, file)));
    })
    .map((manifest) => manifest.path);
}

/** The tests a change needs although no import leads from them to a changed file. */
export function requiredTests(input: {
  changed: readonly string[];
  testFiles: readonly string[];
  testText: (test: string) => string;
  manifests: readonly Manifest[];
  exists?: (repoPath: string) => boolean;
}): string[] {
  const pinning = manifestsPinning(input.changed, input.manifests);
  const found = input.testFiles.filter((test) => {
    const text = input.testText(test);
    return (
      scansRepository(text) ||
      pinning.some((manifest) => referencesSource(text, manifest, test, input.exists))
    );
  });
  return [...new Set([...DELIVERY_TESTS, ...found])].sort();
}
