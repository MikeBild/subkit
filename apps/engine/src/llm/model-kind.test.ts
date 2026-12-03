import { describe, expect, test } from "bun:test";
import { isChatModelId, withoutDatedDuplicates } from "./model-kind.ts";

describe("chat model filter", () => {
  test("keeps chat models and drops other kinds", () => {
    const listed = [
      "gpt-5.4-mini",
      "claude-sonnet-5-5",
      "gemini-2.5-flash",
      "text-embedding-3-small",
      "tts-1",
      "whisper-1",
      "dall-e-3",
      "gpt-image-1",
      "omni-moderation-latest",
      "gpt-4o-realtime-preview",
      "gpt-4o-audio-preview",
      "gpt-4o-search-preview",
      "babbage-002",
      "gpt-3.5-turbo-instruct",
      "ft:gpt-4o-mini:org",
      "gemini-2.0-flash-live-001",
    ];
    expect(listed.filter(isChatModelId)).toEqual([
      "gpt-5.4-mini",
      "claude-sonnet-5-5",
      "gemini-2.5-flash",
    ]);
  });

  test("hides dated snapshots when the alias is listed", () => {
    expect(
      withoutDatedDuplicates(["gpt-4o", "gpt-4o-2024-08-06", "claude-haiku-4-5-20251001"]),
    ).toEqual(["gpt-4o", "claude-haiku-4-5-20251001"]);
  });
});
