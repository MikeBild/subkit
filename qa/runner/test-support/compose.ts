import { createHash } from "node:crypto";
import { chmod, writeFile } from "node:fs/promises";
import { join } from "node:path";

// Pinned from Docker's official release checksums, using the same download-then-
// verify pattern as scripts/install-rcodesign.ts. Never trust a worker's PATH.
// https://github.com/docker/compose/releases/download/v2.39.4/checksums.txt
const version = "2.39.4";
const assets: Readonly<Record<string, { name: string; sha256: string }>> = {
  "linux/x64": {
    name: "docker-compose-linux-x86_64",
    sha256: "7af95166a730b87e172d4fc9aefea8725d3c6c7327d59149267b452114ddb7d4",
  },
  "linux/arm64": {
    name: "docker-compose-linux-aarch64",
    sha256: "49082844b87f03cdcd5f5bbef1ba8c9c897b7a2dfb80cea18d61ec8ca6117e0c",
  },
  "darwin/x64": {
    name: "docker-compose-darwin-x86_64",
    sha256: "ec56a48c47ff30db7626f980f36e48d9573114626c2beb6b76b47dd6ff4aa63c",
  },
  "darwin/arm64": {
    name: "docker-compose-darwin-aarch64",
    sha256: "718d09670f2017cdb7bfabccebdbf00b3f971a7e560afc13512b4334796e3cf0",
  },
};

// Setup needs HTTPS access; subsequent Compose config calls are entirely offline
// and do not use a Docker daemon or socket. The caller owns the temporary directory.
export async function installCompose(directory: string): Promise<string> {
  const target = `${process.platform}/${process.arch}`;
  const asset = assets[target];
  if (!asset) throw new Error(`No pinned QA Compose resolver for ${target}`);
  const url = `https://github.com/docker/compose/releases/download/v${version}/${asset.name}`;
  const response = await fetch(url, { signal: AbortSignal.timeout(60_000) });
  if (!response.ok) throw new Error(`QA Compose download failed: HTTP ${response.status}`);
  const bytes = new Uint8Array(await response.arrayBuffer());
  const actual = createHash("sha256").update(bytes).digest("hex");
  if (actual !== asset.sha256) throw new Error(`QA Compose checksum mismatch for ${target}`);
  const path = join(directory, "docker-compose");
  await writeFile(path, bytes, { mode: 0o600 });
  await chmod(path, 0o755);
  return path;
}
