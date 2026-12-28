import { describe, expect, test } from "bun:test";
import { CredentialRequestError } from "../request.ts";
import { classifyRefreshRefusal } from "./refresh-refusal.ts";

const providerAnswer = (status: number, error?: string) =>
  new CredentialRequestError(
    "credential_request_failed",
    status,
    error === undefined ? {} : { error },
  );

describe("bug #1746: only a real rejection of the sign-in or the client counts", () => {
  test("the three client codes name a rejected client", () => {
    for (const code of ["deleted_client", "invalid_client", "unauthorized_client"] as const)
      expect(classifyRefreshRefusal(providerAnswer(401, code))).toEqual({
        kind: "client_rejected",
        code,
      });
  });

  test("invalid_grant rejects the sign-in", () => {
    expect(classifyRefreshRefusal(providerAnswer(400, "invalid_grant"))).toEqual({
      kind: "sign_in_rejected",
    });
  });

  test("a network failure, a timeout or a server error is temporary", () => {
    expect(classifyRefreshRefusal(new TypeError("fetch failed"))).toEqual({ kind: "temporary" });
    expect(
      classifyRefreshRefusal(Object.assign(new Error("timed out"), { name: "TimeoutError" })),
    ).toEqual({ kind: "temporary" });
    expect(classifyRefreshRefusal(new CredentialRequestError("credential_request_failed"))).toEqual(
      { kind: "temporary" },
    );
    expect(classifyRefreshRefusal(providerAnswer(503))).toEqual({ kind: "temporary" });
    expect(classifyRefreshRefusal(providerAnswer(500, "server_error"))).toEqual({
      kind: "temporary",
    });
    expect(classifyRefreshRefusal(providerAnswer(503, "temporarily_unavailable"))).toEqual({
      kind: "temporary",
    });
    expect(
      classifyRefreshRefusal(new CredentialRequestError("credential_response_rejected", 502)),
    ).toEqual({ kind: "temporary" });
    expect(classifyRefreshRefusal(null)).toEqual({ kind: "temporary" });
  });

  test("a token endpoint without OAuth error codes rejects the sign-in only by 400, 401 or 403", () => {
    for (const status of [400, 401, 403])
      expect(
        classifyRefreshRefusal(new CredentialRequestError("credential_response_rejected", status)),
      ).toEqual({ kind: "sign_in_rejected" });
    expect(
      classifyRefreshRefusal(new CredentialRequestError("credential_response_rejected", 429)),
    ).toEqual({ kind: "temporary" });
  });

  test("Cognito names a rejected refresh token apart from throttling", () => {
    const cognito = (type: string) =>
      new CredentialRequestError("credential_response_rejected", 400, { error: type });
    expect(classifyRefreshRefusal(cognito("NotAuthorizedException"))).toEqual({
      kind: "sign_in_rejected",
    });
    expect(classifyRefreshRefusal(cognito("TooManyRequestsException"))).toEqual({
      kind: "temporary",
    });
  });
});

describe("Cognito error bodies", () => {
  test("only the safe error type is kept, never the message", async () => {
    const { cognitoErrorType } = await import("./client.ts");
    expect(
      cognitoErrorType(
        '{"__type":"NotAuthorizedException","message":"Refresh Token has expired secret-detail"}',
      ),
    ).toBe("NotAuthorizedException");
    expect(cognitoErrorType('{"__type":"com.amazon#TooManyRequestsException"}')).toBe(
      "TooManyRequestsException",
    );
    expect(cognitoErrorType('{"__type":"bad type <script>"}')).toBeNull();
    expect(cognitoErrorType("not json")).toBeNull();
  });
});
