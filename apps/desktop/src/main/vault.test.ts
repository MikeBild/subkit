import { afterEach, beforeEach, describe, expect, mock, test } from "bun:test";
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

let available = true;
let refused = "";

mock.module("electron", () => ({
  safeStorage: {
    isEncryptionAvailable: () => available,
    encryptString: (value: string) => Buffer.from(`sealed:${value}`),
    decryptString: (sealed: Buffer) => {
      const text = sealed.toString();
      if (!text.startsWith("sealed:") || (refused && text.includes(refused)))
        throw new Error("decrypt failed");
      return text.slice("sealed:".length);
    },
  },
}));

const { SecretVault } = await import("./vault.ts");

let dir = "";
let path = "";
beforeEach(() => {
  available = true;
  refused = "";
  dir = mkdtempSync(join(tmpdir(), "vault-"));
  path = join(dir, "device-vault.json");
});
afterEach(() => rmSync(dir, { recursive: true, force: true }));

const copies = () => readdirSync(dir).filter((name) => name.includes(".kept-"));

describe("device vault", () => {
  test("only an item that was never stored reads as absent", () => {
    const vault = new SecretVault(path);
    expect(vault.get("runner-key:a")).toBeNull();
    vault.set("runner-key:a", "one");
    expect(vault.get("runner-key:a")).toBe("one");
    expect(vault.opens("runner-key:a")).toBe(true);
    expect(vault.opens("runner-key:b")).toBe(false);
  });

  test("an unavailable keychain is an error and leaves the stored value alone", () => {
    const vault = new SecretVault(path);
    vault.set("runner-key:a", "one");
    const before = readFileSync(path, "utf8");
    available = false;
    expect(() => vault.get("runner-key:a")).toThrow("local_keychain_unavailable");
    expect(() => vault.opens("runner-key:a")).toThrow("local_keychain_unavailable");
    expect(() => vault.set("runner-key:a", "two")).toThrow("local_keychain_unavailable");
    expect(readFileSync(path, "utf8")).toBe(before);
    available = true;
    expect(vault.get("runner-key:a")).toBe("one");
  });

  test("replacing an item the keychain cannot open keeps the old vault as a copy", () => {
    const vault = new SecretVault(path);
    vault.set("runner-key:a", "one");
    const before = readFileSync(path, "utf8");
    refused = "one";
    expect(() => vault.get("runner-key:a")).toThrow("local_keychain_refused");
    expect(vault.opens("runner-key:a")).toBe(false);
    vault.set("runner-key:a", "two");
    expect(vault.get("runner-key:a")).toBe("two");
    expect(copies()).toHaveLength(1);
    expect(readFileSync(join(dir, copies()[0] ?? ""), "utf8")).toBe(before);
  });

  test("a vault that cannot be read refuses every access", () => {
    mkdirSync(path);
    const vault = new SecretVault(path);
    expect(() => vault.get("runner-key:a")).toThrow("local_file_unreadable");
    expect(() => vault.set("runner-key:a", "two")).toThrow("local_file_unreadable");
    expect(() => vault.set("runner-key:a", null)).toThrow("local_file_unreadable");
    expect(() => vault.list()).toThrow("local_file_unreadable");
  });

  test.each([
    ["broken text", '{"schema":"subkit-device'],
    ["another schema", JSON.stringify({ schema: "other", items: { a: 1 } })],
  ])("%s is kept as a copy before the first write", (_name, broken) => {
    writeFileSync(path, broken);
    const vault = new SecretVault(path);
    expect(vault.get("runner-key:a")).toBeNull();
    expect(vault.list()).toEqual([]);
    expect(readFileSync(path, "utf8")).toBe(broken);
    vault.set("runner-key:a", "one");
    expect(vault.get("runner-key:a")).toBe("one");
    expect(copies()).toHaveLength(1);
    expect(readFileSync(join(dir, copies()[0] ?? ""), "utf8")).toBe(broken);
  });
});
