import { expect, test } from "bun:test";
import { telegramStartCode, telegramWorkspaceId } from "./persistence/pairing.ts";

test("accepts only an explicit private Telegram start payload", () => {
  const code = "a".repeat(32);
  expect(telegramStartCode(`/start ${code}`)).toBe(code);
  expect(telegramStartCode(`/start ${code} extra`)).toBeNull();
  expect(telegramStartCode("hello")).toBeNull();
  expect(telegramStartCode(`/start ${"x".repeat(12)}`)).toBeNull();
  expect(telegramWorkspaceId("100", "200")).toBe("100:200");
});
