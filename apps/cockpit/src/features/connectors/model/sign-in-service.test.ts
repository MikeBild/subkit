import { expect, test } from "bun:test";
import { ApiError } from "@/api/client";
import { unconfirmedSignInService } from "./sign-in-service";

const failure = (code: string, details?: Record<string, unknown>) =>
  Object.assign(Object.create(ApiError.prototype), { code, details });

test("only the engine's question about the sign-in service asks the person", () => {
  const code = "mcp_oauth_issuer_unconfirmed";
  const issuer = "https://login.example.com";
  expect(unconfirmedSignInService(failure(code, { issuer }))).toBe(issuer);
  expect(unconfirmedSignInService(failure(code, { issuer: "no address" }))).toBeNull();
  expect(unconfirmedSignInService(failure(code))).toBeNull();
  expect(unconfirmedSignInService(failure("bad_request", { issuer }))).toBeNull();
  expect(unconfirmedSignInService(new Error(issuer))).toBeNull();
});
