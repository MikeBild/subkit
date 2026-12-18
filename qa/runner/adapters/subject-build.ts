import { copyFile, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

// Only these two pinned manifests have been verified on the public mirrors.
const mirrors = [
  [
    "docker.io/oven/bun:1.4.5-debian@sha256:3dddea58e1f8f2240eca906b023fedb944f9a8352515a35309fd0c879fe00aaa",
    "builder",
    "mirror.gcr.io/",
  ],
  [
    "docker.io/library/ubuntu:26.04@sha256:d66b366dac61b575bee2aef07e9c26e8070096fbe84a3d4d3eb0da069b5d76db",
    "runtime",
    "public.ecr.aws/docker/",
  ],
] as const;

export async function buildSubjectImage(
  root: string,
  build: (fileArgs: string[]) => Promise<void>,
  env: Readonly<Record<string, string | undefined>> = process.env,
) {
  try {
    await build([]);
  } catch (error) {
    if (
      env.RUNNER_ENVIRONMENT !== "github-hosted" ||
      env.RUNNER_OS !== "Linux" ||
      !(error instanceof Error) ||
      !error.message.startsWith("docker build exited ")
    )
      throw error;
    const failure = error.message.match(
      /failed to resolve source metadata for (\S+): [^\n]*\b429 Too Many Requests\b/,
    );
    if (!failure || !mirrors.some(([ref]) => ref === failure[1])) throw error;

    const original = join(root, "Dockerfile");
    const source = await readFile(original, "utf8");
    const lines = source.split("\n");
    if (
      !mirrors.some(
        ([ref, stage]) => ref === failure[1] && lines.includes(`FROM ${ref} AS ${stage}`),
      )
    )
      throw error;
    const rewritten = lines.map((line) => {
      for (const [ref, stage, prefix] of mirrors)
        if (line === `FROM ${ref} AS ${stage}`) return line.replace("docker.io/", prefix);
      return line;
    });
    const dir = await mkdtemp(join(tmpdir(), "qa-subject-"));
    try {
      const file = join(dir, "Dockerfile");
      await writeFile(file, rewritten.join("\n"));
      await copyFile(original + ".dockerignore", file + ".dockerignore").catch((err) => {
        if (err.code !== "ENOENT") throw err;
      });
      console.warn(
        "QA image metadata rate limited (429). Retrying once with pinned public mirrors.",
      );
      await build(["-f", file]);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  }
}
