import { describe, expect, test } from "bun:test";
import { ApiError } from "@/api/client";
import { decisionFailure } from "./decision-failure";

function apiError(status: number, code: string): ApiError {
  return new ApiError(status, { code, message: code }, null);
}

describe("decisionFailure", () => {
  test("asks to sign in again when the session behind the answer has ended", () => {
    expect(decisionFailure(apiError(401, "unauthorized"))).toBe("sign_in");
    expect(decisionFailure(apiError(401, "human_session_required"))).toBe("sign_in");
    expect(decisionFailure(apiError(403, "csrf_rejected"))).toBe("sign_in");
    expect(decisionFailure(apiError(401, "browser_session_required"))).toBe("sign_in");
  });

  test("offers another try for every other failure", () => {
    expect(decisionFailure(apiError(500, "internal_error"))).toBe("retry");
    expect(decisionFailure(apiError(409, "elicitation_already_resolved"))).toBe("retry");
    expect(decisionFailure(new Error("network down"))).toBe("retry");
    expect(decisionFailure(undefined)).toBe("retry");
    expect(decisionFailure({ status: "401", code: "unauthorized" })).toBe("retry");
    expect(decisionFailure({ status: 401 })).toBe("sign_in");
  });
});
