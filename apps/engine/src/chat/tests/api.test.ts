import { describe, expect, test } from "bun:test";
import { ChatEventJobSchema } from "../api.ts";

describe("ChatEventJobSchema", () => {
  test("accepts a well-formed mention job", () => {
    const r = ChatEventJobSchema.safeParse({
      event: {
        platform: "slack",
        workspace_id: "T_HANDLER",
        channel_id: "C1",
        user_id: "U1",
        kind: "mention",
        text: "hi",
        raw: {},
      },
    });
    expect(r.success).toBe(true);
  });

  test("rejects an event with an empty workspace_id", () => {
    const r = ChatEventJobSchema.safeParse({
      event: {
        platform: "slack",
        workspace_id: "",
        channel_id: "C1",
        user_id: "U1",
        kind: "mention",
        raw: {},
      },
    });
    expect(r.success).toBe(false);
  });

  test("rejects an unknown platform", () => {
    const r = ChatEventJobSchema.safeParse({
      event: {
        platform: "discord",
        workspace_id: "X",
        channel_id: "C1",
        user_id: "U1",
        kind: "mention",
        raw: {},
      },
    });
    expect(r.success).toBe(false);
  });
});
