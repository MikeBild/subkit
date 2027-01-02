import { afterEach, describe, expect, test } from "bun:test";
import { chmod, mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { installSubject } from "./adapters/subject.ts";
import { executeSuite } from "./adapters/suite.ts";
import { parseCatalog, type Suite } from "./core/catalog.ts";
import { releaseOnlySuites, selectSuites } from "./core/plan.ts";
import { mainTag, type Subject } from "./core/subject.ts";

const root = join(import.meta.dir, "../..");
const commit = "665b6cd748e9".padEnd(40, "0");
const tag = mainTag("14.21.0", commit);
const imageId = `sha256:${"b".repeat(64)}`;

const originalPath = process.env.PATH;
const scratch: string[] = [];
afterEach(async () => {
  process.env.PATH = originalPath;
  for (const dir of scratch.splice(0)) await rm(dir, { recursive: true, force: true });
});
const temporary = async () => {
  const dir = await mkdtemp(join(tmpdir(), "main-subject-"));
  scratch.push(dir);
  return dir;
};

const mainSubject = (assetsDir: string): Subject => ({
  kind: "main",
  tag,
  version: "14.21.0",
  commit,
  engineImage: `subkit-qa-subject:main-${commit.slice(0, 12)}`,
  artifactSha256: "c".repeat(64),
  assetsDir,
  assetDigests: {},
});

async function install(docker: string) {
  const dir = await temporary();
  await mkdir(join(dir, "bin"));
  await mkdir(join(dir, "qa/coverage"), { recursive: true });
  for (const name of ["engine_linux_x64", "SHA256SUMS", "SHA256SUMS.sig", "subject-public-key.pem"])
    await writeFile(join(dir, name), "fixture");
  await writeFile(join(dir, "bin/docker"), `#!/bin/sh\n${docker}\n`);
  await chmod(join(dir, "bin/docker"), 0o755);
  process.env.PATH = `${join(dir, "bin")}:${originalPath}`;
  const file = join(dir, "subject.json");
  const env = await installSubject(dir, mainSubject(dir), file);
  return { release: JSON.parse(env.QA_RELEASE!), file: JSON.parse(await readFile(file, "utf8")) };
}

describe("bug #1830: journey suites run against the main subject", () => {
  test("the suites get the ID of the locally loaded main image", async () => {
    const { release, file } = await install(`echo ${imageId}`);
    expect(release.engine_config_digest).toBe(imageId);
    expect(file).toEqual(release);
  });

  test("without a local image the subject claims no image identity", async () => {
    const { release } = await install("exit 1");
    expect(release).not.toHaveProperty("engine_config_digest");
  });

  test("the usage CSV consumer knows the version of a main subject", async () => {
    const dir = await temporary();
    await writeFile(join(dir, "usage.csv"), "wrong\n");
    const consume = (release: string) =>
      Bun.spawnSync(
        ["python3", join(root, "qa/finance/operating/consume.py"), join(dir, "usage.csv"), release],
        { stderr: "pipe" },
      ).stderr.toString();
    for (const release of ["v14.21.0", tag])
      expect(consume(release)).not.toContain("Missing release version");
    for (const release of ["latest", "v14.21.0-main.xyz"])
      expect(consume(release)).toContain("Missing release version");
  });

  test("a suite that needs signed releases is left out of a main run with its reason", async () => {
    const catalog = parseCatalog(
      JSON.parse(await readFile(join(root, "qa/journeys/catalog.json"), "utf8")),
    );
    const request = (kind: "main" | "release") => ({
      platform: "linux-x64" as const,
      subject: { kind } as Subject,
    });
    const name = "cli-engine-alignment";
    expect(selectSuites(catalog, request("main")).map((entry) => entry.name)).not.toContain(name);
    expect(selectSuites(catalog, request("release")).map((entry) => entry.name)).toContain(name);
    expect(releaseOnlySuites(catalog, request("main"))).toEqual([
      { name, reason: expect.stringContaining("signed") },
    ]);
    expect(releaseOnlySuites(catalog, request("release"))).toEqual([]);
    expect(releaseOnlySuites(catalog, { ...request("main"), only: ["cli-support"] })).toEqual([]);
  });
});

describe("bug #1830: a launcher that stops early names the command", () => {
  const launch = async (scripts: Record<string, string>) => {
    const dir = await temporary();
    for (const [name, source] of Object.entries(scripts)) await writeFile(join(dir, name), source);
    const suite: Suite = {
      kind: "receipt",
      platform: "linux-x64",
      command: ["bash", "run.sh"],
      budgetMinutes: 1,
      subjects: ["main"],
      cases: ["case"],
    };
    const { run } = await executeSuite("suite", suite, {
      root: dir,
      workDir: join(dir, "work"),
      subject: mainSubject(dir),
      subjectEnv: {},
      ports: [1, 2, 3],
      journeys: [],
    });
    return run;
  };

  test("a bare check names its script, line and source text, never its values", async () => {
    const run = await launch({
      "run.sh":
        "set -euo pipefail\ntrap 'code=$?; echo \"$code\" > code' EXIT\nsecret=hidden\nif false; then :; fi\nfalse || true\n[[ $secret == expected ]]\n",
    });
    expect(run.exitCode).toBe(1);
    expect(run.launcherError).toBe("run.sh:6: [[ $secret == expected ]] exited 1");
  });

  test("a wrapper reports the command inside the script it started", async () => {
    const run = await launch({
      "run.sh": 'set -euo pipefail\nstatus=0\nbash inner.sh "$1" || status=$?\nexit "$status"\n',
      "inner.sh": "set -euo pipefail\ncheck() {\n  test one = two\n}\ncheck\n",
    });
    expect(run.exitCode).toBe(1);
    expect(run.launcherError).toBe("inner.sh:3: test one = two exited 1");
  });

  test("a launcher that succeeds reports nothing", async () => {
    const run = await launch({ "run.sh": "set -euo pipefail\nbash -ec false || true\n" });
    expect(run.exitCode).toBe(0);
    expect(run.launcherError).toBeUndefined();
  });
});
