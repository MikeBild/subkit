import { expect, test } from "bun:test";
import { chmod, mkdtemp, readdir, rm, stat, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { readEnv } from "../env.ts";
import { runWithTestEnv, TEST_MASTER_KEY } from "../test-helpers/determinism/env.ts";
import { loadOrCreateMasterKey, useExistingMasterKey } from "./master-key-file.ts";

test("concurrent first boots publish a single private key and restart reuses it", async () => {
  const root = await mkdtemp(join(tmpdir(), "subkit-master-key-"));
  try {
    const directory = join(root, "keys");
    const keys = await Promise.all(
      Array.from({ length: 8 }, () => loadOrCreateMasterKey(directory, async () => true)),
    );
    expect(new Set(keys).size).toBe(1);
    expect(keys[0]).toMatch(/^[0-9a-f]{64}$/);
    expect(await readdir(directory)).toEqual(["master.key"]);
    expect((await stat(join(directory, "master.key"))).mode & 0o777).toBe(0o600);
    expect(await loadOrCreateMasterKey(directory, async () => false)).toBe(keys[0]!);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("refuses to replace missing, unsafe or corrupt keys in an existing installation", async () => {
  const root = await mkdtemp(join(tmpdir(), "subkit-master-key-"));
  const path = join(root, "master.key");
  try {
    await expect(loadOrCreateMasterKey(root, async () => false)).rejects.toThrow(
      /Restore the original/,
    );
    expect(await readdir(root)).toEqual([]);
    await writeFile(path, "broken", { mode: 0o600 });
    await expect(loadOrCreateMasterKey(root, async () => true)).rejects.toThrow(/64 hex/);
    await chmod(path, 0o644);
    await expect(loadOrCreateMasterKey(root, async () => true)).rejects.toThrow(/0600/);
    await rm(path);
    await symlink(join(root, "missing-target"), path);
    await expect(loadOrCreateMasterKey(root, async () => true)).rejects.toThrow();
    expect(await readdir(root)).toEqual(["master.key"]);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("maintenance commands load the server key, honor an override and never create a missing key", async () => {
  const root = await mkdtemp(join(tmpdir(), "subkit-maintenance-key-"));
  try {
    await runWithTestEnv({ STATE_DIRECTORY: root, MASTER_KEY: undefined }, async () => {
      await useExistingMasterKey();
      expect(readEnv("MASTER_KEY")).toBeUndefined();
      expect(await readdir(root)).toEqual([]);
      const key = await loadOrCreateMasterKey(join(root, "keys"), async () => true);
      await useExistingMasterKey();
      expect(readEnv("MASTER_KEY")).toBe(key);
    });
    await runWithTestEnv({ STATE_DIRECTORY: root, MASTER_KEY: TEST_MASTER_KEY }, async () => {
      await useExistingMasterKey();
      expect(readEnv("MASTER_KEY")).toBe(TEST_MASTER_KEY);
    });
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
