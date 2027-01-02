import type { SubjectKind } from "./catalog.ts";

// Verified by release.py before the subject crosses the prepare/shard boundary.
export interface ReleaseEvidence {
  readonly asset_sizes?: Readonly<Record<string, number>> | undefined;
  readonly engine_linux_amd64_digest?: string | undefined;
  readonly engine_config_digest?: string | undefined;
  readonly engine_revision_label?: string | null | undefined;
  readonly artifact_scope?: "native-macos" | undefined;
}

export interface Subject {
  readonly releaseEvidence?: ReleaseEvidence;
  readonly kind: SubjectKind;
  readonly tag: string;
  readonly version: string;
  readonly commit: string;
  readonly engineImage: string;
  /** The ID of the locally loaded main image; a release names it in its evidence. */
  readonly engineImageId?: string;
  readonly artifactSha256: string;
  readonly assetsDir?: string;
  readonly assetDigests: Readonly<Record<string, string>>;
  /** The release lists a signed Desktop manifest; a Linux subject carries no Desktop digests. */
  readonly shipsDesktop?: boolean;
  readonly releaseId?: number;
  readonly publishedAt?: string;
}

const COMMIT = /^[a-f0-9]{40}$/;
const SHA256 = /^[a-f0-9]{64}$/;

export function mainTag(version: string, commit: string): string {
  if (!COMMIT.test(commit)) throw new Error("A main subject needs a full commit SHA");
  return `v${version}-main.${commit.slice(0, 12)}`;
}

export function validateSubject(subject: Subject): Subject {
  if (!COMMIT.test(subject.commit)) throw new Error("Subject commit must be a full SHA");
  if (!SHA256.test(subject.artifactSha256))
    throw new Error("Subject artifact digest must be SHA-256");
  if (!/^v\d+\.\d+\.\d+/.test(subject.tag))
    throw new Error("Subject tag must start with a SemVer version");
  const tag =
    subject.kind === "main" ? mainTag(subject.version, subject.commit) : `v${subject.version}`;
  if (subject.tag !== tag)
    throw new Error(`Subject tag ${subject.tag} does not match its version and commit (${tag})`);
  if (subject.kind === "main" && !subject.assetsDir)
    throw new Error("A main subject needs its assets directory");
  return subject;
}

export const subjectLabel = (subject: Subject): string =>
  subject.kind === "main" ? `main@${subject.commit.slice(0, 12)}` : subject.tag;

export function pinFile(subject: Subject): Record<string, unknown> {
  return {
    schema_version: 1,
    tag: subject.tag,
    commit: subject.commit,
    release_id: subject.releaseId ?? 0,
    published_at: subject.publishedAt ?? null,
    desktop:
      subject.kind === "release" &&
      (subject.shipsDesktop === true || "subkit-desktop-mac-arm64.dmg" in subject.assetDigests),
    clipper: true,
    engine_image: subject.engineImage,
    subject: subject.kind,
    previous: [],
  };
}

export function releaseMetadata(subject: Subject): Record<string, unknown> {
  return {
    ...(subject.kind === "release" ? subject.releaseEvidence : {}),
    release_id: subject.releaseId ?? 0,
    tag: subject.tag,
    version: subject.version,
    product_commit: subject.commit,
    published_at: subject.publishedAt ?? null,
    engine_image: subject.engineImage,
    asset_digests: subject.assetDigests,
    subject: subject.kind,
    ...(subject.kind === "main" && subject.engineImageId
      ? { engine_config_digest: subject.engineImageId }
      : {}),
    ...(subject.assetsDir ? { assets_dir: subject.assetsDir } : {}),
  };
}

export function occurrenceOf(
  kind: "nightly" | "release" | "manual",
  subject: Subject,
  at: Date,
  requestId?: string,
): string {
  if (kind === "release") return `release-${subject.tag}`;
  if (kind === "nightly")
    return `nightly-${at.toISOString().slice(0, 10)}-${subject.commit.slice(0, 12)}`;
  return `manual-${requestId ?? at.toISOString()}`;
}
