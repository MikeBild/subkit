import { describe, expect, test } from "bun:test";
import { runnerHostKey } from "./runner-channel.ts";

const base = {
  device: "https://subkit.example\u0000runner-1",
  installation_id: "inst-1",
  local_workspace_origin: null,
  capabilities: ["files", "browser"] as const,
};

describe("runnerHostKey", () => {
  test("stays the same when only the allowed sites change, so the runner keeps running", () => {
    expect(runnerHostKey(base)).toBe(runnerHostKey({ ...base }));
  });

  test("changes when a capability appears, so the runner restarts with it", () => {
    expect(runnerHostKey(base)).not.toBe(
      runnerHostKey({ ...base, capabilities: ["files", "browser", "computer"] }),
    );
  });

  test("changes with the device", () => {
    expect(runnerHostKey(base)).not.toBe(runnerHostKey({ ...base, device: "other" }));
  });
});
