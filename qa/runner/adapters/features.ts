import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join, normalize } from "node:path";
import type { Catalog } from "../core/catalog.ts";
import type { FeatureTree } from "../core/feature-check.ts";

const readText = (path: string): string | null => {
  try {
    return statSync(path).isFile() ? readFileSync(path, "utf8") : null;
  } catch {
    return null;
  }
};

export function loadFeatureTree(root: string, catalog: Catalog): FeatureTree {
  const base = join(root, "features");
  const folders = existsSync(base)
    ? readdirSync(base, { withFileTypes: true })
        .filter((entry) => entry.isDirectory())
        .map((entry) => entry.name)
        .sort()
    : [];
  return {
    index: readText(join(base, "INDEX.md")),
    folders,
    specs: new Map(folders.map((folder) => [folder, readText(join(base, folder, "spec.md"))])),
    target: readText(join(root, "packages/ui/contract/TARGET.md")),
    journeys: new Map(catalog.journeys.map((journey) => [journey.id, journey.status])),
    read: (path) => {
      const clean = normalize(path);
      return clean.startsWith("..") || clean.startsWith("/") ? null : readText(join(root, clean));
    },
  };
}
