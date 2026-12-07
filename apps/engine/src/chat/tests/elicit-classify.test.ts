import { describe, expect, test } from "bun:test";
import { NoSuchToolError } from "ai";
import { ElicitationActorMismatchError } from "../../conversations/public/elicitation.ts";
import { classifyChatElicitError } from "../card-answers.ts";
import { CHANNEL_NOTICES } from "../i18n/channel-notices.ts";

describe("classifyChatElicitError — surface_unsupported", () => {
  test("NoSuchToolError (authoring tool on chat) → surface_unsupported with a redirect", () => {
    const err = new NoSuchToolError({ toolName: "create_skill" });
    const c = classifyChatElicitError(err);
    expect(c.kind).toBe("surface_unsupported");
    if (c.kind === "surface_unsupported") {
      expect(c.tool_name).toBe("create_skill");
      expect(c.user_text.toLowerCase()).toContain("read-only");
      expect(c.user_text).toMatch(/subkit CLI|portal/i);
    }
  });

  test("an unrelated error still falls through to rethrow", () => {
    expect(classifyChatElicitError(new Error("boom")).kind).toBe("rethrow");
  });

  test("a German tenant is told in German who can confirm", () => {
    const err = new ElicitationActorMismatchError("c1", "u2");
    const c = classifyChatElicitError(err, { notices: CHANNEL_NOTICES.de, style: "bare" });
    if (c.kind !== "actor_mismatch") throw new Error(`unexpected ${c.kind}`);
    expect(c.user_text).toBe(CHANNEL_NOTICES.de.notYours("bare"));
  });

  test("a German tenant gets the refusal in German", () => {
    const err = new NoSuchToolError({ toolName: "create_skill" });
    const c = classifyChatElicitError(err, { notices: CHANNEL_NOTICES.de, style: "subkit" });
    if (c.kind !== "surface_unsupported") throw new Error(`unexpected ${c.kind}`);
    expect(c.user_text).toBe(CHANNEL_NOTICES.de.surfaceUnsupported);
  });
});
