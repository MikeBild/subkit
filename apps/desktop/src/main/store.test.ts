import { afterEach, expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { type StoreData, signOutProfile, upsertProfile } from "../shared/profiles.ts";
import { ProfileStore } from "./store.ts";

const dirs: string[] = [];
afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

test("bug #1621: every profile change is announced, so notes of a sign-out can be discarded", () => {
  const dir = mkdtempSync(join(tmpdir(), "store-"));
  dirs.push(dir);
  const seen: StoreData[] = [];
  const store = new ProfileStore(
    join(dir, "profiles.json"),
    (error) => {
      throw error;
    },
    (data) => seen.push(data),
  );
  store.load();
  store.update((data) =>
    upsertProfile(data, "https://test.invalid", { installationId: "a", cockpitPath: "/a" }),
  );
  const id = store.data.profiles[0]?.id ?? "";
  store.update((data) => signOutProfile(data, id), false);
  expect(seen).toHaveLength(2);
  expect(seen[1]?.profiles[0]?.installationId).toBeNull();
});
