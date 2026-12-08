import { afterEach, describe, expect, test } from "bun:test";
import { chmodSync, copyFileSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const repo = join(import.meta.dir, "..", "..");
const zero = "0".repeat(40);
const longHeader = `feat(conversations): ${"x".repeat(80)}`;
const dirs: string[] = [];

afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

function sandbox() {
  const root = mkdtempSync(join(tmpdir(), "pre-push-"));
  dirs.push(root);
  const remote = join(root, "remote.git");
  const work = join(root, "work");
  const bin = join(root, "bin");
  mkdirSync(bin);
  for (const tool of ["bun", "gitleaks"]) {
    const stub = join(bin, tool);
    writeFileSync(stub, "#!/bin/sh\nexit 0\n");
    chmodSync(stub, 0o755);
  }
  const env = {
    ...process.env,
    PATH: `${bin}:${process.env.PATH}`,
    GIT_AUTHOR_NAME: "t",
    GIT_AUTHOR_EMAIL: "t@example.com",
    GIT_COMMITTER_NAME: "t",
    GIT_COMMITTER_EMAIL: "t@example.com",
    GIT_CONFIG_GLOBAL: "/dev/null",
    GIT_CONFIG_NOSYSTEM: "1",
  };
  const git = (...args: string[]) => {
    const result = Bun.spawnSync(["git", ...args], { cwd: work, env });
    if (result.exitCode !== 0) throw new Error(`git ${args.join(" ")}: ${result.stderr}`);
    return result.stdout.toString().trim();
  };
  Bun.spawnSync(["git", "init", "-q", "--bare", "-b", "main", remote], { env });
  Bun.spawnSync(["git", "init", "-q", "-b", "main", work], { env });
  mkdirSync(join(work, "scripts"));
  mkdirSync(join(work, ".githooks"));
  copyFileSync(
    join(repo, "scripts/check-commit-message.sh"),
    join(work, "scripts/check-commit-message.sh"),
  );
  copyFileSync(join(repo, ".githooks/pre-push"), join(work, ".githooks/pre-push"));
  git("remote", "add", "origin", remote);
  let n = 0;
  const commit = (message: string) => {
    n += 1;
    writeFileSync(join(work, `f${n}.txt`), String(n));
    git("add", "-A");
    git("commit", "-q", "--no-verify", "-m", message);
    return git("rev-parse", "HEAD");
  };
  const push = (ref: string) => git("push", "-q", "--no-verify", "origin", ref);
  const prePush = (localSha: string, remoteSha: string) =>
    Bun.spawnSync(["bash", ".githooks/pre-push", "origin", remote], {
      cwd: work,
      env,
      stdin: Buffer.from(`refs/heads/topic ${localSha} refs/heads/topic ${remoteSha}\n`),
    });
  return { git, commit, push, prePush };
}

describe("pre-push commit-message range", () => {
  test("a pushed branch that merged a main with an over-long header pushes", () => {
    const s = sandbox();
    s.commit("chore: start");
    s.push("main");
    s.git("checkout", "-q", "-b", "topic");
    const pushed = s.commit("fix(engine): first change");
    s.push("topic");
    s.git("checkout", "-q", "main");
    s.commit(longHeader);
    s.push("main");
    s.git("checkout", "-q", "topic");
    s.git("merge", "-q", "--no-edit", "--no-verify", "main");
    const local = s.commit("fix(engine): second change");
    expect(s.prePush(local, pushed).exitCode).toBe(0);
  });

  test("a new branch based on a main with an over-long header pushes", () => {
    const s = sandbox();
    s.commit("chore: start");
    s.commit(longHeader);
    s.push("main");
    s.git("checkout", "-q", "-b", "topic");
    const local = s.commit("fix(engine): a change");
    expect(s.prePush(local, zero).exitCode).toBe(0);
  });

  test("a new over-long commit on the branch is still refused", () => {
    const s = sandbox();
    s.commit("chore: start");
    s.commit(longHeader);
    s.push("main");
    s.git("checkout", "-q", "-b", "topic");
    const pushed = s.commit("fix(engine): first change");
    s.push("topic");
    s.git("merge", "-q", "--no-edit", "--no-verify", "main");
    const local = s.commit(`fix(engine): ${"y".repeat(95)}`);
    const result = s.prePush(local, pushed);
    expect(result.exitCode).toBe(1);
    expect(result.stderr.toString()).toContain("header exceeds 100 chars");
  });

  test("a new over-long commit on a new branch is still refused", () => {
    const s = sandbox();
    s.commit("chore: start");
    s.push("main");
    s.git("checkout", "-q", "-b", "topic");
    const local = s.commit(`fix(engine): ${"y".repeat(95)}`);
    expect(s.prePush(local, zero).exitCode).toBe(1);
  });
});
