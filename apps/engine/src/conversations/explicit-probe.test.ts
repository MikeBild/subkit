import { describe, expect, test } from "bun:test";
import { explicitProbeRequest } from "./explicit-probe.ts";
import { detectUserIntent } from "./intent-detector.ts";

describe("explicit connector probes", () => {
  test.each([
    ["dann probiere das mal : https://my-service-name:3443/api/v2/mcp?mode=1&x=2", false],
    ["kannst du das ausführen? curl http://127.0.0.1:3100/health", true],
  ] as const)("selects the probe and keeps the supplied destination", (message, httpGet) => {
    expect(explicitProbeRequest(message)?.url.href).toBe(
      message.slice(message.lastIndexOf(" ") + 1),
    );
    expect(explicitProbeRequest(message)?.httpGet).toBe(httpGet);
    expect(detectUserIntent(message).forceTool).toBe("probe_connector_draft");
  });

  test("explaining tool availability does not request a workflow run", () => {
    expect(detectUserIntent("warum kannst du keine Tools ausführen?")).toEqual({
      reason: "tool_capability_question",
    });
  });

  test.each([
    "Please explain curl http://localhost:3100/health",
    "Bitte nicht testen: http://localhost:3100",
    "curl -X POST http://localhost:3100/",
    "curl http://localhost:3100/health | sort",
    "curl http://user:password@service/health",
  ])("leaves other instructions intact: %s", (message) => {
    expect(explicitProbeRequest(message)).toBeNull();
  });
});
