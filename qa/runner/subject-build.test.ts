import { expect, test } from "bun:test";
import { existsSync } from "node:fs";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { buildSubjectImage } from "./adapters/subject-build.ts";

const hosted = { RUNNER_ENVIRONMENT: "github-hosted", RUNNER_OS: "Linux" };
const source = await readFile("Dockerfile", "utf8");
const refs = source
  .split("\n")
  .filter((l) => l.startsWith("FROM docker.io/"))
  .map((l) => l.split(" ")[1]!);
const failure = (ref: string) =>
  new Error(
    `docker build exited 1: failed to resolve source metadata for ${ref}: unexpected status 429 Too Many Requests`,
  );

test("a successful build reads the original Dockerfile directly", async () => {
  const calls: string[][] = [];
  await buildSubjectImage(
    ".",
    async (args) => {
      calls.push(args);
    },
    hosted,
  );
  expect(calls).toEqual([[]]);
});
for (const ref of refs) {
  test(`metadata quota for ${ref.split("@")[0]} uses the same pins once`, async () => {
    let tmp = "";
    const root = await mkdtemp(join(tmpdir(), "subject-test-"));
    try {
      const original = source + "\nRUN echo preserved\n";
      await writeFile(join(root, "Dockerfile"), original);
      await writeFile(join(root, "Dockerfile.dockerignore"), "skip\n");
      let calls = 0;
      await buildSubjectImage(
        root,
        async (args) => {
          if (++calls === 1) throw failure(ref);
          expect(args[0]).toBe("-f");
          tmp = args[1]!;
          expect(await readFile(tmp, "utf8")).toBe(
            original
              .replace("FROM docker.io/oven/", "FROM mirror.gcr.io/oven/")
              .replace("FROM docker.io/library/", "FROM public.ecr.aws/docker/library/"),
          );
          expect(await readFile(tmp + ".dockerignore", "utf8")).toBe("skip\n");
        },
        hosted,
      );
      expect(calls).toBe(2);
      expect(existsSync(tmp)).toBe(false);
      expect(await readFile(join(root, "Dockerfile"), "utf8")).toBe(original);
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });
}
test("a second quota failure is terminal and removes the temporary Dockerfile", async () => {
  let tmp = "";
  let calls = 0;
  const error = failure(refs[0]!);
  await expect(
    buildSubjectImage(
      ".",
      async (args) => {
        calls++;
        tmp = args[1] ?? "";
        throw error;
      },
      hosted,
    ),
  ).rejects.toBe(error);
  expect(calls).toBe(2);
  expect(tmp).toEndWith("/Dockerfile");
  expect(existsSync(tmp)).toBe(false);
});
test("no retry outside hosted Linux, for other failures or for unreviewed sources", async () => {
  const ref = refs[0]!;
  for (const [env, error] of [
    [{}, failure(ref)],
    [{ ...hosted, RUNNER_ENVIRONMENT: "self-hosted" }, failure(ref)],
    [{ ...hosted, RUNNER_OS: "macOS" }, failure(ref)],
    [hosted, new Error(failure(ref).message.replace("429 Too Many Requests", "403 Forbidden"))],
    [hosted, new Error("docker build exited 1: RUN returned 429 Too Many Requests")],
    [hosted, failure(ref.split("@")[0]!)],
    [hosted, failure(ref.replace(/@sha256:.+/, "@sha256:" + "0".repeat(64)))],
  ] as const) {
    let calls = 0;
    await expect(
      buildSubjectImage(
        ".",
        async () => {
          calls++;
          throw error;
        },
        env,
      ),
    ).rejects.toBe(error);
    expect(calls).toBe(1);
  }
});
