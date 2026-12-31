import { afterEach, describe, expect, test } from "bun:test";
import {
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { endedOwners } from "../shared/note-outbox.ts";
import { type StoreData, signOutProfile, upsertProfile } from "../shared/profiles.ts";
import { appLog } from "./app-log.ts";
import { JsonFile, ProfileStore } from "./store.ts";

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
    (_before, after) => seen.push(after),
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

describe("local JSON files", () => {
  const folder = () => {
    const dir = mkdtempSync(join(tmpdir(), "store-"));
    dirs.push(dir);
    return dir;
  };
  const list = (path: string) => new JsonFile(path, Array.isArray);

  test("a missing file is empty and is written for the owner only, without leftovers", () => {
    const dir = folder();
    const path = join(dir, "nested", "a.json");
    const file = list(path);
    expect(file.read()).toBeNull();
    expect(file.status).toBe("missing");
    file.write([1]);
    expect(file.read()).toEqual([1]);
    expect(file.status).toBe("ok");
    expect(readdirSync(join(dir, "nested"))).toEqual(["a.json"]);
    if (process.platform !== "win32") expect(statSync(path).mode & 0o777).toBe(0o600);
  });

  test.each(['[{"text":"private words', "", '{"not":"a list"}'])(
    "corrupt content %p is kept under its own name each time before a write",
    (broken) => {
      const dir = folder();
      const path = join(dir, "a.json");
      for (const round of [1, 2]) {
        writeFileSync(path, broken);
        const file = list(path);
        file.read();
        file.read();
        expect(file.status).toBe("corrupt");
        expect(readFileSync(path, "utf8")).toBe(broken);
        file.write([round]);
        file.write([round]);
        const kept = readdirSync(dir).filter((name) => name.startsWith("a.json.kept-"));
        expect(kept).toHaveLength(round);
        for (const name of kept) expect(readFileSync(join(dir, name), "utf8")).toBe(broken);
        expect(JSON.parse(readFileSync(path, "utf8"))).toEqual([round]);
      }
      expect(appLog.tail(500).join("\n")).not.toContain("private words");
    },
  );

  test("a file that could not be read is not overwritten even once it is readable again", () => {
    const path = join(folder(), "a.json");
    mkdirSync(path);
    const file = list(path);
    expect(file.read()).toBeNull();
    expect(file.status).toBe("unreadable");
    rmSync(path, { recursive: true });
    writeFileSync(path, "[7]");
    expect(() => file.write([1])).toThrow("local_file_unreadable: a.json (EISDIR)");
    expect(readFileSync(path, "utf8")).toBe("[7]");
    expect(file.read()).toEqual([7]);
    file.write([8]);
    expect(file.read()).toEqual([8]);
  });

  test("a failed write leaves no temporary file behind", () => {
    const dir = folder();
    const path = join(dir, "a.json");
    const file = list(path);
    file.read();
    mkdirSync(join(path, "in-the-way"), { recursive: true });
    expect(() => file.write([1])).toThrow();
    expect(readdirSync(dir)).toEqual(["a.json"]);
  });
});

describe("profiles that did not load cleanly", () => {
  const change = (data: StoreData) =>
    upsertProfile(data, "https://test.invalid", { installationId: "a", cockpitPath: "/a" });
  const open = (path: string) => {
    const errors: unknown[] = [];
    const ended: string[] = [];
    const store = new ProfileStore(
      path,
      (error) => errors.push(error),
      (before, after) => ended.push(...endedOwners(before, after)),
    );
    store.load();
    return { store, errors, ended };
  };

  test("unreadable profiles stay on disk while the app works in memory", () => {
    const dir = mkdtempSync(join(tmpdir(), "store-"));
    dirs.push(dir);
    const path = join(dir, "profiles.json");
    mkdirSync(path);
    const { store, errors, ended } = open(path);
    store.update(change);
    expect(store.data.profiles).toHaveLength(1);
    expect(String(errors[0])).toContain("local_file_unreadable");
    expect(statSync(path).isDirectory()).toBe(true);
    expect(ended).toEqual([]);
  });

  test("corrupt profiles are kept as a copy and do not discard the notes of earlier sign-ins", () => {
    const dir = mkdtempSync(join(tmpdir(), "store-"));
    dirs.push(dir);
    const path = join(dir, "profiles.json");
    writeFileSync(path, '{"version":1,"profiles":[');
    const { store, errors, ended } = open(path);
    store.update(change);
    expect(errors).toEqual([]);
    expect(ended).toEqual([]);
    expect(readdirSync(dir).filter((name) => name.includes(".kept-"))).toHaveLength(1);
    const next = open(path);
    expect(next.store.data.profiles).toHaveLength(1);
    next.store.update((data) => data);
    expect(next.ended).toEqual([]);
    next.store.update((data) => signOutProfile(data, data.profiles[0]?.id ?? ""));
    expect(next.ended).toHaveLength(1);
  });
});
