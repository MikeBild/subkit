import { describe, expect, test } from "bun:test";
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";

const SRC = join(import.meta.dir, "..", "..");

const REMOVED = [
  "chat/adapter.ts",
  "chat/api.ts#validateElicitationOutput",
  "chat/elicit-routing.ts",
  "chat/google/cards.ts",
  "chat/slack/adapter.ts",
  "chat/slack/block-kit.ts",
  "chat/slack/payloads.ts",
  "chat/slack/verifier.ts",
  "chat/slack/decisions/blocks.ts",
  "chat/telegram/adapter.ts",
  "chat/telegram/approval.ts",
  "chat/turn-lock.ts",
] as const;

const REMOVED_SYMBOLS = [
  "ChatInteractionEnvelopeSchema",
  "ChatViewMetadataSchema",
  "encodeInteractionEnvelope",
  "validateElicitationOutput",
  "routeChatInteraction",
  "answerChatElicitation",
  "telegramApprovalButtons",
  "renderElicitationCard",
  "pendingDecisionBlocks",
  "handleSyncInteraction",
] as const;

function sources(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return name === "node_modules" ? [] : sources(path);
    return path.endsWith(".ts") ? [path] : [];
  });
}

const FILES = sources(SRC).filter((path) => !path.endsWith("removed-channel-code.test.ts"));

describe("replaced channel code stays removed", () => {
  test("the replaced files do not exist", () => {
    const present = REMOVED.filter((entry) => !entry.includes("#")).filter((path) =>
      existsSync(join(SRC, path)),
    );
    expect(present).toEqual([]);
  });

  test("no source imports a replaced file", () => {
    const offenders = FILES.flatMap((file) => {
      const text = readFileSync(file, "utf8");
      const specifiers = [...text.matchAll(/from\s+"([^"]+)"/g)].map((match) => match[1] ?? "");
      return specifiers
        .filter((spec) => spec.startsWith("."))
        .map((spec) => relative(SRC, join(file, "..", spec)))
        .filter((target) => REMOVED.includes(target as (typeof REMOVED)[number]))
        .map((target) => `${relative(SRC, file)} -> ${target}`);
    });
    expect(offenders).toEqual([]);
  });

  test("no source names a replaced symbol", () => {
    const offenders = FILES.flatMap((file) => {
      const text = readFileSync(file, "utf8");
      return REMOVED_SYMBOLS.filter((symbol) => new RegExp(`\\b${symbol}\\b`).test(text)).map(
        (symbol) => `${relative(SRC, file)}: ${symbol}`,
      );
    });
    expect(offenders).toEqual([]);
  });
});
