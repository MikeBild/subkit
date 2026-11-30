import { generateKeyPairSync } from "node:crypto";
import { createMockServer, jsonResponse } from "../../../test-helpers/mock-http.ts";

export async function startCredentialOAuthServer() {
  let issued = 0;
  let lastGrant: string | null = null;
  let subject: string | null = null;
  const { publicKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
  const signingKey = {
    ...publicKey.export({ format: "jwk" }),
    kid: "fixture-signing-key",
    use: "sig",
    alg: "RS256",
  };
  const server = await createMockServer(async (req, res) => {
    const url = new URL(req.url ?? "/", "http://localhost");
    if (url.pathname === "/.well-known/openid-configuration") {
      return jsonResponse(res, 200, {
        issuer: server.baseUrl,
        authorization_endpoint: `${server.baseUrl}/authorize`,
        token_endpoint: `${server.baseUrl}/token`,
        jwks_uri: `${server.baseUrl}/jwks`,
        response_types_supported: ["code", "token"],
        grant_types_supported: ["authorization_code", "client_credentials", "refresh_token"],
        code_challenge_methods_supported: ["S256"],
        token_endpoint_auth_methods_supported: [
          "client_secret_post",
          "client_secret_basic",
          "private_key_jwt",
        ],
        subject_types_supported: ["public"],
        id_token_signing_alg_values_supported: ["RS256"],
      });
    }
    if (url.pathname === "/jwks" && req.method === "GET") {
      return jsonResponse(res, 200, { keys: [signingKey] });
    }
    if (url.pathname === "/token" && req.method === "POST") {
      const chunks: Buffer[] = [];
      for await (const chunk of req) chunks.push(Buffer.from(chunk));
      const form = new URLSearchParams(Buffer.concat(chunks).toString("utf8"));
      lastGrant = form.get("grant_type");
      issued += 1;
      return jsonResponse(res, 200, {
        access_token: `at-${issued}`,
        token_type: "Bearer",
        expires_in: 3600,
        refresh_token: `rt-${issued}`,
        scope: form.get("scope") ?? "",
        ...(subject === null ? {} : { sub: subject }),
      });
    }
    return jsonResponse(res, 404, { error: "not_found" });
  });
  return {
    baseUrl: server.baseUrl,
    issuedCount: () => issued,
    lastGrantType: () => lastGrant,
    setSubject(value: string | null) {
      subject = value;
    },
    close: server.close,
  };
}
