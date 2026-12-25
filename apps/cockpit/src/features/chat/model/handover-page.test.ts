import { describe, expect, test } from "bun:test";
import { handoverPageAfterEnd, handoverPageProblem, pageMayReload } from "./handover-page";

describe("the live page of a waiting handover", () => {
  test("tells an offline device from any other failure", () => {
    expect(handoverPageProblem({ code: "device_offline" })).toBe("offline");
    expect(handoverPageProblem({ code: "takeover_not_found" })).toBe("failed");
    expect(handoverPageProblem(new Error("network"))).toBe("failed");
  });

  test("a page that never showed failed, a page that was shown ended", () => {
    expect(handoverPageAfterEnd(false)).toBe("failed");
    expect(handoverPageAfterEnd(true)).toBe("ended");
  });

  test("warns about a fresh page only after the browser may have closed", () => {
    const asked = "2026-12-24T10:00:00Z";
    expect(pageMayReload(asked, Date.parse("2026-12-24T10:14:00Z"))).toBe(false);
    expect(pageMayReload(asked, Date.parse("2026-12-24T10:15:00Z"))).toBe(true);
    expect(pageMayReload(null, Date.parse("2026-12-24T10:15:00Z"))).toBe(false);
  });
});
