import { access, mkdir, mkdtemp, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  mainTag,
  pinFile,
  type ReleaseEvidence,
  releaseMetadata,
  type Subject,
  validateSubject,
} from "../core/subject.ts";
import { buildSubjectImage } from "./subject-build.ts";
import { capture, readJson, sha256File } from "./system.ts";

const MAIN_ASSETS = [
  "engine_linux_x64",
  "subkit-linux-x64",
  "subkit-darwin-arm64",
  "docker-compose.yml",
  "subkit-clipper.zip",
  "subkit-desktop-runner.cjs",
];

const docker = (cwd: string, ...args: string[]) => capture(["docker", ...args], cwd);

async function imageExists(cwd: string, image: string): Promise<boolean> {
  try {
    await docker(cwd, "image", "inspect", image);
    return true;
  } catch {
    return false;
  }
}

export async function dockerAvailable(cwd: string): Promise<boolean> {
  try {
    await docker(cwd, "info", "--format", "{{.ServerVersion}}");
    return true;
  } catch {
    return false;
  }
}

async function buildImageAssets(root: string, outDir: string, commit: string, version: string) {
  const image = `subkit-qa-subject:main-${commit.slice(0, 12)}`;
  if (!(await imageExists(root, image)))
    await buildSubjectImage(root, async (fileArgs) => {
      await docker(
        root,
        "build",
        ...fileArgs,
        "-q",
        "-t",
        image,
        "--build-arg",
        `ENGINE_VERSION=${version}`,
        "--label",
        `org.opencontainers.image.revision=${commit}`,
        ".",
      );
    });
  const runtime = (await docker(root, "create", image)).trim();
  try {
    await docker(
      root,
      "cp",
      `${runtime}:/usr/local/bin/engine.bin`,
      join(outDir, "engine_linux_x64"),
    );
    const binaries = await mkdtemp(join(tmpdir(), "subkit-binaries-"));
    try {
      await docker(root, "cp", `${runtime}:/usr/local/share/subkit/binaries/.`, binaries);
      for (const name of ["subkit-linux-x64", "subkit-darwin-arm64"])
        if ((await readdir(binaries)).includes(name))
          await Bun.write(join(outDir, name), Bun.file(join(binaries, name)));
    } finally {
      await rm(binaries, { recursive: true, force: true });
    }
  } finally {
    await docker(root, "rm", runtime);
  }
  const imageId = (await docker(root, "image", "inspect", "--format", "{{.Id}}", image))
    .trim()
    .replace(/^sha256:/, "");
  return { engineImage: image, artifactSha256: imageId };
}

async function compileAssets(root: string, outDir: string) {
  if (process.platform !== "linux" || process.arch !== "x64")
    throw new Error("Without Docker the main subject compiles on Linux x64 only");
  const engine = join(outDir, "engine_linux_x64");
  await capture(["bun", "run", "build", "assets"], root);
  await capture(["bun", "run", "build", "engine", "--skip-deps", "--outfile", engine], root);
  await capture(
    ["bun", "run", "build", "subkit", "--skip-deps", "--outfile", join(outDir, "subkit-linux-x64")],
    root,
  );
  return { engineImage: "", artifactSha256: await sha256File(engine) };
}

/**
 * The SubKit Desktop runner bundle, built by the Desktop's own build script exactly as the app ships it
 * (`dist/runner.cjs`, forked as its utility process). Optional: without it only the journeys that host
 * the runner report blocked.
 */
async function buildDesktopRunner(root: string, outDir: string): Promise<void> {
  const desktop = join(root, "apps/desktop");
  try {
    await capture(["bun", "install", "--frozen-lockfile", "--ignore-scripts"], desktop);
    await capture(["bun", "run", "scripts/build.ts", "--production"], desktop);
    await Bun.write(
      join(outDir, "subkit-desktop-runner.cjs"),
      Bun.file(join(desktop, "dist/runner.cjs")),
    );
  } catch (error) {
    console.warn(
      `The main subject has no Desktop runner bundle: ${error instanceof Error ? error.message : String(error)}`,
    );
  }
}

export async function buildMainSubject(root: string, outDir: string): Promise<Subject> {
  const commit = (await capture(["git", "rev-parse", "HEAD"], root)).trim();
  const version = ((await readJson(join(root, "package.json"))) as { version: string }).version;
  await rm(outDir, { recursive: true, force: true });
  await mkdir(outDir, { recursive: true });
  const built = (await dockerAvailable(root))
    ? await buildImageAssets(root, outDir, commit, version)
    : await compileAssets(root, outDir);
  await capture(["bun", "scripts/build-clipper.ts"], root);
  await Bun.write(
    join(outDir, "subkit-clipper.zip"),
    Bun.file(join(root, "assets/clipper/clipper.zip")),
  );
  await Bun.write(join(outDir, "docker-compose.yml"), Bun.file(join(root, "docker-compose.yml")));
  await buildDesktopRunner(root, outDir);
  const digests: Record<string, string> = {};
  const sums: string[] = [];
  for (const name of MAIN_ASSETS) {
    const hex = await sha256File(join(outDir, name)).catch(() => null);
    if (!hex) continue;
    digests[name] = `sha256:${hex}`;
    sums.push(`${hex}  ${name}`);
  }
  for (const required of ["engine_linux_x64", "subkit-linux-x64", "docker-compose.yml"])
    if (!digests[required]) throw new Error(`The main subject is missing ${required}`);
  await writeFile(join(outDir, "SHA256SUMS"), `${sums.join("\n")}\n`);
  await signManifest(outDir);
  return validateSubject({
    kind: "main",
    tag: mainTag(version, commit),
    version,
    commit,
    engineImage: built.engineImage,
    artifactSha256: built.artifactSha256,
    assetsDir: outDir,
    assetDigests: digests,
    publishedAt: new Date(
      (await capture(["git", "show", "-s", "--format=%cI", commit], root)).trim(),
    ).toISOString(),
  });
}

export const subjectPublicKey = (assetsDir: string): string =>
  join(assetsDir, "subject-public-key.pem");

async function signManifest(outDir: string): Promise<void> {
  const keys = await mkdtemp(join(tmpdir(), "subkit-subject-key-"));
  try {
    const key = join(keys, "private.pem");
    await capture(["openssl", "genpkey", "-algorithm", "ed25519", "-out", key], outDir);
    await capture(
      ["openssl", "pkey", "-in", key, "-pubout", "-out", subjectPublicKey(outDir)],
      outDir,
    );
    await capture(
      [
        "openssl",
        "pkeyutl",
        "-sign",
        "-inkey",
        key,
        "-rawin",
        "-in",
        join(outDir, "SHA256SUMS"),
        "-out",
        join(outDir, "SHA256SUMS.sig"),
      ],
      outDir,
    );
  } finally {
    await rm(keys, { recursive: true, force: true });
  }
}

export async function resolveReleaseSubject(
  root: string,
  tag: string,
  scratch: string,
  native = false,
): Promise<Subject> {
  const output = join(scratch, "release-output");
  await rm(output, { force: true });
  await capture(
    ["python3", "qa/release.py", native ? "resolve-native" : "resolve-tag", tag],
    root,
    {
      ...(process.env as Record<string, string>),
      QA_RUNTIME: join(scratch, "resolve"),
      GITHUB_OUTPUT: output,
    },
  );
  const lines = (await Bun.file(output).text()).split("\n");
  const line = lines.find((entry) => entry.startsWith("release="));
  if (!line) throw new Error(`Release ${tag} did not resolve`);
  const metadata = JSON.parse(line.slice("release=".length)) as ReleaseEvidence & {
    tag: string;
    version: string;
    product_commit: string;
    engine_image: string;
    asset_digests: Record<string, string>;
    release_id: number;
    published_at: string;
  };
  const engine =
    (native
      ? metadata.asset_digests["subkit-desktop-mac-arm64.dmg"]
      : metadata.asset_digests.engine_linux_x64) ??
    Object.values(metadata.asset_digests)[0] ??
    "";
  return validateSubject({
    kind: "release",
    tag: metadata.tag,
    version: metadata.version,
    commit: metadata.product_commit,
    engineImage: metadata.engine_image,
    artifactSha256: engine.replace(/^sha256:/, ""),
    assetDigests: metadata.asset_digests,
    shipsDesktop: lines.includes("desktop=true"),
    releaseId: metadata.release_id,
    publishedAt: metadata.published_at,
    releaseEvidence: {
      asset_sizes: metadata.asset_sizes,
      engine_linux_amd64_digest: metadata.engine_linux_amd64_digest,
      engine_config_digest: metadata.engine_config_digest,
      engine_revision_label: metadata.engine_revision_label,
      artifact_scope: metadata.artifact_scope,
    },
  });
}

async function withLocalImageId(root: string, subject: Subject): Promise<Subject> {
  if (subject.kind !== "main" || !subject.engineImage) return subject;
  if (!(await imageExists(root, subject.engineImage))) return subject;
  const inspected = await docker(
    root,
    "image",
    "inspect",
    "--format",
    "{{.Id}}",
    subject.engineImage,
  );
  return { ...subject, engineImageId: inspected.trim() };
}

export async function installSubject(
  root: string,
  selected: Subject,
  subjectFile: string,
): Promise<Record<string, string>> {
  const subject = await withLocalImageId(root, selected);
  if (subject.kind === "main" && subject.assetsDir) {
    for (const name of new Set([
      "engine_linux_x64",
      "SHA256SUMS",
      "SHA256SUMS.sig",
      "subject-public-key.pem",
      ...Object.keys(subject.assetDigests),
    ])) {
      await access(join(subject.assetsDir, name));
    }
  }
  await writeFile(
    join(root, "qa/coverage/release-pin.json"),
    `${JSON.stringify(pinFile(subject), null, 2)}\n`,
  );
  await writeFile(subjectFile, `${JSON.stringify(releaseMetadata(subject), null, 2)}\n`);
  const common = {
    SUBKIT_IMAGE: subject.engineImage,
    QA_RELEASE_TAG: subject.tag,
    QA_VERSION: subject.version,
    QA_RELEASE: JSON.stringify(releaseMetadata(subject)),
  };
  if (subject.kind !== "main" || !subject.assetsDir) return common;
  return {
    ...common,
    QA_SUBJECT: subjectFile,
    QA_RELEASE_PUBLIC_KEY: subjectPublicKey(subject.assetsDir),
    PATH: `${join(root, "qa/runner/shims")}:${process.env.PATH ?? ""}`,
  };
}
