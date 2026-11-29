import { randomBytes, randomUUID } from "node:crypto";
import { constants } from "node:fs";
import { link, mkdir, open, unlink } from "node:fs/promises";
import { join } from "node:path";
import { type Executor, lockAndCheckFreshVaultDatabase } from "../db/index.ts";
import { readEnv, useFileMasterKey } from "../env.ts";
import { assertCryptoKeyOrExit, parseMasterKeyHex } from "./aes-gcm.ts";

function hasCode(error: unknown, code: string): boolean {
  return error instanceof Error && "code" in error && error.code === code;
}

async function readMasterKey(path: string): Promise<string> {
  const file = await open(path, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
  try {
    const info = await file.stat();
    if (!info.isFile() || (info.mode & 0o077) !== 0 || info.size > 66)
      throw new Error(`Restore the original MASTER_KEY or a private master.key (0600) at ${path}.`);
    const key = (await file.readFile("utf8")).replace(/\r?\n$/, "");
    parseMasterKeyHex(key);
    return key;
  } finally {
    await file.close();
  }
}

function keyDirectory(): string {
  return join(readEnv("STATE_DIRECTORY")?.split(":")[0] || "/var/lib/subkit", "keys");
}

async function readExistingMasterKey(directory: string): Promise<string | undefined> {
  try {
    return await readMasterKey(join(directory, "master.key"));
  } catch (error) {
    if (!hasCode(error, "ENOENT")) throw error;
    return undefined;
  }
}

export async function useExistingMasterKey(): Promise<void> {
  if (readEnv("MASTER_KEY")) return;
  const existing = await readExistingMasterKey(keyDirectory());
  if (existing !== undefined) useFileMasterKey(existing);
}

export async function initializeServerMasterKey(tx: Executor): Promise<void> {
  const fresh = await lockAndCheckFreshVaultDatabase(tx);
  if (!readEnv("MASTER_KEY")) {
    useFileMasterKey(await loadOrCreateMasterKey(keyDirectory(), async () => fresh));
  }
  assertCryptoKeyOrExit();
}

export async function loadOrCreateMasterKey(
  directory: string,
  databaseIsFresh: () => Promise<boolean>,
): Promise<string> {
  const path = join(directory, "master.key");
  const existing = await readExistingMasterKey(directory);
  if (existing !== undefined) return existing;
  if (!(await databaseIsFresh()))
    throw new Error(
      `Existing SubKit database. Restore the original MASTER_KEY or ${path} from backup.`,
    );

  await mkdir(directory, { recursive: true, mode: 0o700 });
  const temporary = join(directory, `.master-key-${randomUUID()}`);
  const file = await open(temporary, "wx", 0o600);
  try {
    try {
      await file.writeFile(`${randomBytes(32).toString("hex")}\n`);
      await file.sync();
    } finally {
      await file.close();
    }
    try {
      await link(temporary, path);
    } catch (error) {
      if (!hasCode(error, "EEXIST")) throw error;
    }
    const parent = await open(directory, "r");
    try {
      await parent.sync();
    } finally {
      await parent.close();
    }
    return await readMasterKey(path);
  } finally {
    await unlink(temporary);
  }
}
