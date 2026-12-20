import { afterEach, describe, expect, test } from "bun:test";
import { createHash } from "node:crypto";
import { chmod, mkdir, mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { executeSuite } from "./adapters/suite.ts";
import type { Suite } from "./core/catalog.ts";
import { assessSuite } from "./core/outcome.ts";
import { mainTag, releaseMetadata, type Subject } from "./core/subject.ts";

// Bug #1616: the issue-close retest of stripe-recipes against main exited 1 after about a second.
// The launcher compared the CLI with the main tag (v<version>-main.<sha>) instead of the subject
// version, expected a release-only engine_config_digest, and wrote no reason anywhere, so the
// runner could only say "The suite exited 1 without a receipt".

const root = join(import.meta.dir, "../..");
const version = "14.18.2";
const commit = "1e58855fdaaa".padEnd(40, "0");
const engineImage = `subkit-qa-subject:main-${commit.slice(0, 12)}`;
const localImageId = `sha256:${"b".repeat(64)}`;

const FAKE_DOCKER = `#!/usr/bin/env bash
printf '%s\\n' "$*" >> "$FAKE_DOCKER_LOG"
if [[ $1 == compose ]]; then
  shift
  while [[ $1 == -p || $1 == -f ]]; do shift 2; done
  case $1 in
    ps) [[ " $* " == *" -q engine "* ]] && echo fake-engine-container; exit 0 ;;
    exec) echo "$FAKE_ENGINE_VERSION"; exit 0 ;;
    *) exit 0 ;;
  esac
fi
case "$1 $2" in
  "inspect --format") if [[ $3 == '{{.Image}}' ]]; then echo "$FAKE_RUNNING_IMAGE_ID"; else echo "$SUBKIT_IMAGE"; fi ;;
  "image inspect") echo "$FAKE_LOCAL_IMAGE_ID" ;;
  "ps -aq"|"volume ls"|"network ls") ;;
  *) echo "fake docker: unsupported $*" >&2; exit 1 ;;
esac
`;

const scratch: string[] = [];
afterEach(async () => {
  for (const dir of scratch.splice(0)) await rm(dir, { recursive: true, force: true });
});

const sha256 = (bytes: string) => `sha256:${createHash("sha256").update(bytes).digest("hex")}`;

interface Launch {
  readonly cliVersion?: string;
  readonly engineVersion?: string;
  readonly runningImageId?: string;
}

async function launchAgainstMain(options: Launch = {}) {
  const dir = await mkdtemp(join(tmpdir(), "stripe-main-subject-"));
  scratch.push(dir);
  const assets = join(dir, "assets");
  const bin = join(dir, "bin");
  const output = join(dir, "evidence");
  await mkdir(assets);
  await mkdir(bin);
  const cli = `#!/usr/bin/env bash\necho ${options.cliVersion ?? version}\n`;
  const compose = "services: {}\n";
  await writeFile(join(assets, "subkit-linux-x64"), cli, { mode: 0o755 });
  await writeFile(join(assets, "docker-compose.yml"), compose);
  await writeFile(join(assets, "SHA256SUMS"), "");
  await writeFile(join(assets, "SHA256SUMS.sig"), "");
  await writeFile(join(bin, "docker"), FAKE_DOCKER);
  await chmod(join(bin, "docker"), 0o755);
  const subject: Subject = {
    kind: "main",
    tag: mainTag(version, commit),
    version,
    commit,
    engineImage,
    artifactSha256: localImageId.slice("sha256:".length),
    assetsDir: assets,
    assetDigests: {
      "subkit-linux-x64": sha256(cli),
      "docker-compose.yml": sha256(compose),
    },
  };
  const metadata = releaseMetadata(subject);
  const subjectFile = join(dir, "subject.json");
  await writeFile(subjectFile, JSON.stringify(metadata));
  const child = Bun.spawn(["bash", "qa/exploratory/recipes-stripe/run.sh", output], {
    cwd: root,
    env: {
      PATH: `${bin}:${process.env.PATH ?? ""}`,
      HOME: dir,
      TMPDIR: dir,
      QA_SUBJECT: subjectFile,
      QA_RELEASE: JSON.stringify(metadata),
      QA_RELEASE_TAG: subject.tag,
      QA_VERSION: version,
      SUBKIT_IMAGE: engineImage,
      FAKE_DOCKER_LOG: join(dir, "docker.log"),
      FAKE_ENGINE_VERSION: options.engineVersion ?? `subkit-engine ${version}`,
      FAKE_RUNNING_IMAGE_ID: options.runningImageId ?? localImageId,
      FAKE_LOCAL_IMAGE_ID: localImageId,
    },
    stdout: "pipe",
    stderr: "pipe",
  });
  const exitCode = await child.exited;
  const stderr = await new Response(child.stderr).text();
  const runner = JSON.parse(await readFile(join(output, "runner.json"), "utf8")) as {
    stage: string;
    exit_code: number;
    error?: string;
  };
  return { exitCode, stderr, runner, files: await readdir(output) };
}

describe("bug #1616: stripe-recipes runs against the main subject", () => {
  test("a main subject passes the release and compose identity checks and stops only at the unreachable engine", async () => {
    const { exitCode, runner } = await launchAgainstMain();
    expect(exitCode).not.toBe(0);
    expect(runner.stage).toBe("bootstrap");
    expect(runner.error).toContain("bootstrap");
  }, 30_000);

  test("a CLI that differs from the subject version fails at release with a readable reason", async () => {
    const { exitCode, stderr, runner, files } = await launchAgainstMain({ cliVersion: "14.18.1" });
    expect(exitCode).toBe(1);
    expect(runner.stage).toBe("release");
    expect(runner.error).toContain("CLI version 14.18.1 differs from the subject version 14.18.2");
    expect(stderr).toContain("CLI version 14.18.1 differs from the subject version 14.18.2");
    // A setup failure leaves no empty receipt that looks like a written one.
    expect(files).not.toContain("spec-results.json");
  }, 30_000);

  test("a running engine that is not the locally built main image fails at compose with a readable reason", async () => {
    const { exitCode, runner } = await launchAgainstMain({
      runningImageId: `sha256:${"c".repeat(64)}`,
    });
    expect(exitCode).toBe(1);
    expect(runner.stage).toBe("compose");
    expect(runner.error).toContain(`differs from the subject engine image ${localImageId}`);
  }, 30_000);

  test("an engine that reports another version fails at compose with a readable reason", async () => {
    const { exitCode, runner } = await launchAgainstMain({
      engineVersion: "subkit-engine 14.18.1",
    });
    expect(exitCode).toBe(1);
    expect(runner.stage).toBe("compose");
    expect(runner.error).toContain("does not report the subject version 14.18.2");
  }, 30_000);
});

async function subjectEngineImage(metadata: Record<string, unknown>) {
  const dir = await mkdtemp(join(tmpdir(), "subject-engine-image-"));
  scratch.push(dir);
  await writeFile(join(dir, "docker"), FAKE_DOCKER, { mode: 0o755 });
  const child = Bun.spawn(["bash", "qa/lib/subject-engine-image.sh"], {
    cwd: root,
    env: {
      PATH: `${dir}:${process.env.PATH ?? ""}`,
      QA_RELEASE: JSON.stringify(metadata),
      FAKE_DOCKER_LOG: join(dir, "docker.log"),
      FAKE_LOCAL_IMAGE_ID: localImageId,
    },
    stdout: "pipe",
    stderr: "pipe",
  });
  return {
    exitCode: await child.exited,
    stdout: (await new Response(child.stdout).text()).trim(),
    stderr: await new Response(child.stderr).text(),
  };
}

describe("bug #1616: the expected engine image follows the subject kind", () => {
  test("a release subject expects its signed engine_config_digest", async () => {
    const digest = `sha256:${"d".repeat(64)}`;
    const result = await subjectEngineImage({
      subject: "release",
      engine_image: "mikebild/subkit@sha256:x",
      engine_config_digest: digest,
    });
    expect(result).toMatchObject({ exitCode: 0, stdout: digest });
  });

  test("a release subject without engine_config_digest is refused, never compared with null", async () => {
    const result = await subjectEngineImage({ engine_image: "mikebild/subkit@sha256:x" });
    expect(result.exitCode).not.toBe(0);
    expect(result.stderr).toContain("engine_config_digest");
  });

  test("a main subject expects the ID of its locally built engine image", async () => {
    const result = await subjectEngineImage({ subject: "main", engine_image: engineImage });
    expect(result).toMatchObject({ exitCode: 0, stdout: localImageId });
  });
});

const suite: Suite = {
  kind: "receipt",
  platform: "linux-x64",
  command: [],
  budgetMinutes: 1,
  subjects: ["main", "release"],
  cases: ["stripe-reconcile-available-and-pending-balance"],
  requiredFiles: ["result.json", "runner.json"],
};

describe("bug #1616: an early launcher failure reaches the blocked reason", () => {
  test("assessSuite names the recorded launcher error", () => {
    const result = assessSuite(suite, {
      exitCode: 1,
      timedOut: false,
      receipt: null,
      cleanupVerified: true,
      launcherError: "stage release: CLI version 14.18.1 differs from the subject version 14.18.2",
    });
    expect(result.outcome).toBe("blocked");
    expect(result.reason).toBe(
      "The suite exited 1 without a receipt: stage release: CLI version 14.18.1 differs from the subject version 14.18.2",
    );
  });

  test("without a recorded error the reason stays as before", () => {
    const result = assessSuite(suite, {
      exitCode: 1,
      timedOut: false,
      receipt: null,
      cleanupVerified: true,
    });
    expect(result.reason).toBe("The suite exited 1 without a receipt");
  });

  test("executeSuite reads the error the launcher wrote into runner.json", async () => {
    const workDir = await mkdtemp(join(tmpdir(), "suite-launcher-error-"));
    scratch.push(workDir);
    const execution = await executeSuite(
      "stripe-recipes",
      {
        ...suite,
        command: [
          "bash",
          "-c",
          `printf '{"stage":"release","exit_code":1,"error":"stage release: boom"}\\n' > "$0/runner.json"; exit 1`,
        ],
      },
      {
        journeys: [],
        root,
        workDir,
        subject: {
          kind: "main",
          tag: mainTag(version, commit),
          version,
          commit,
          engineImage,
          artifactSha256: "a".repeat(64),
          assetsDir: workDir,
          assetDigests: {},
        },
        subjectEnv: {},
        ports: [0, 0, 0],
      },
    );
    expect(execution.run.launcherError).toBe("stage release: boom");
    expect(assessSuite(suite, execution.run).reason).toBe(
      "The suite exited 1 without a receipt: stage release: boom",
    );
  });
});
