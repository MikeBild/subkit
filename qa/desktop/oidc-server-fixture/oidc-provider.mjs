#!/usr/bin/env node
/**
 * Disposable OIDC provider for the isolated signed-release Desktop preflight.
 *
 * It implements the authorization-code + PKCE contract exercised by SubKit's
 * configured generic OIDC adapter. It is intentionally loopback-only and
 * creates no external account or public ingress.
 */
import {
  createHash,
  createSign,
  generateKeyPairSync,
  randomBytes,
} from "node:crypto";
import http from "node:http";
import { pathToFileURL, URLSearchParams } from "node:url";

export async function startBrowserIssuer({ host = "127.0.0.1", port = 0, issuerUrl,
  clientId = "qa-desktop-fixture", email = "desktop-fixture@example.test", redirectOrigin, onEvent }) {
  if (!["127.0.0.1", "localhost"].includes(new URL(redirectOrigin).hostname)
      || new URL(redirectOrigin).origin !== redirectOrigin || !redirectOrigin.startsWith("http://")) {
    throw new Error("The callback origin must be an exact loopback HTTP origin");
  }
  let issuer = issuerUrl;
  const events = [];
  const keyPair = generateKeyPairSync("rsa", { modulusLength: 2048 });
  const privateKey = keyPair.privateKey;
  const publicJwk = keyPair.publicKey.export({ format: "jwk" });
  const kid = randomBytes(12).toString("base64url");
  const grants = new Map();

  function b64url(value) {
    return Buffer.from(value).toString("base64url");
  }
  function json(res, status, body) {
    res.writeHead(status, { "content-type": "application/json", "cache-control": "no-store" });
    res.end(JSON.stringify(body));
  }
  function escapeHtml(value) {
    return String(value).replace(/[&<>"']/g, (char) => ({
      "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
    })[char]);
  }
  function parseBody(req) {
    return new Promise((resolve, reject) => {
      let body = "";
      req.setEncoding("utf8");
      req.on("data", (chunk) => {
        body += chunk;
        if (body.length > 16_384) reject(new Error("form too large"));
      });
      req.on("end", () => resolve(new URLSearchParams(body)));
      req.on("error", reject);
    });
  }
  function claimToken(claims) {
    const header = b64url(JSON.stringify({ alg: "RS256", typ: "JWT", kid }));
    const payload = b64url(JSON.stringify(claims));
    const signer = createSign("RSA-SHA256");
    signer.update(`${header}.${payload}`);
    signer.end();
    return `${header}.${payload}.${signer.sign(privateKey).toString("base64url")}`;
  }
  function validRedirect(value) {
    try {
      const url = new URL(value);
      return url.origin === redirectOrigin && url.pathname === "/v1/identity/login/callback";
    } catch {
      return false;
    }
  }
  function diagnostic(event) {
    // Deliberately no states, codes, cookies, or e-mail addresses.
    events.push({ component: "qa_oidc_fixture", event });
    onEvent?.(event);
  }
  function authorizePage(query) {
    const intent = randomBytes(20).toString("base64url");
    grants.set(intent, {
      redirectUri: query.get("redirect_uri") || "",
      state: query.get("state") || "",
      nonce: query.get("nonce") || "",
      codeChallenge: query.get("code_challenge") || "",
      issued: false,
      createdAt: Date.now(),
    });
    return `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>QA identity provider</title></head>
<body><main><h1>QA identity provider</h1><p>Sign in to the isolated SubKit Desktop fixture.</p>
<form method="post" action="/authorize"><input type="hidden" name="intent" value="${escapeHtml(intent)}">
<button type="submit" data-testid="qa-oidc-continue">Continue as fixture user</button></form></main></body></html>`;
  }
  async function handleAuthorize(req, res, url) {
    if (req.method === "GET") {
      const q = url.searchParams;
      if (
        q.get("response_type") !== "code" ||
        q.get("client_id") !== clientId ||
        q.get("code_challenge_method") !== "S256" ||
        !q.get("code_challenge") ||
        !q.get("state") ||
        !q.get("nonce") ||
        !validRedirect(q.get("redirect_uri"))
      ) return json(res, 400, { error: "invalid_request" });
      diagnostic("authorization_page_rendered");
      res.writeHead(200, { "content-type": "text/html; charset=utf-8", "cache-control": "no-store" });
      return res.end(authorizePage(q));
    }
    if (req.method !== "POST") return json(res, 405, { error: "method_not_allowed" });
    const form = await parseBody(req);
    const intent = form.get("intent") || "";
    const grant = grants.get(intent);
    grants.delete(intent);
    if (!grant || grant.issued || Date.now() - grant.createdAt > 120_000) return json(res, 400, { error: "invalid_request" });
    grant.issued = true;
    const code = randomBytes(32).toString("base64url");
    grants.set(code, grant);
    const callback = new URL(grant.redirectUri);
    callback.searchParams.set("code", code);
    callback.searchParams.set("state", grant.state);
    diagnostic("authorization_code_issued");
    res.writeHead(303, { location: callback.toString(), "cache-control": "no-store" });
    res.end();
  }
  async function handleToken(req, res) {
    if (req.method !== "POST") return json(res, 405, { error: "method_not_allowed" });
    const form = await parseBody(req);
    const code = form.get("code") || "";
    const grant = grants.get(code);
    grants.delete(code);
    const verifier = form.get("code_verifier") || "";
    const calculated = createHash("sha256").update(verifier).digest("base64url");
    if (
      !grant ||
      form.get("grant_type") !== "authorization_code" ||
      form.get("client_id") !== clientId ||
      form.get("redirect_uri") !== grant.redirectUri ||
      calculated !== grant.codeChallenge
    ) return json(res, 400, { error: "invalid_grant" });
    const now = Math.floor(Date.now() / 1000);
    const idToken = claimToken({
      iss: issuer, aud: clientId, sub: "qa-desktop-fixture-user",
      email, email_verified: true, name: "Desktop QA Fixture",
      nonce: grant.nonce, iat: now, exp: now + 300,
    });
    diagnostic("pkce_token_granted");
    return json(res, 200, {
      access_token: randomBytes(32).toString("base64url"),
      token_type: "Bearer", expires_in: 300, id_token: idToken,
    });
  }
  const server = http.createServer(async (req, res) => {
    try {
      const url = new URL(req.url || "/", issuer);
      if (url.pathname === "/.well-known/openid-configuration" && req.method === "GET") {
        return json(res, 200, {
          issuer, authorization_endpoint: `${issuer}/authorize`, token_endpoint: `${issuer}/token`,
          jwks_uri: `${issuer}/jwks`, response_types_supported: ["code"],
          grant_types_supported: ["authorization_code"], code_challenge_methods_supported: ["S256"],
          token_endpoint_auth_methods_supported: ["none"],
          claims_supported: ["sub", "email", "email_verified", "name"],
        });
      }
      if (url.pathname === "/jwks" && req.method === "GET") {
        return json(res, 200, { keys: [{ ...publicJwk, use: "sig", alg: "RS256", kid }] });
      }
      if (url.pathname === "/authorize") return await handleAuthorize(req, res, url);
      if (url.pathname === "/token") return await handleToken(req, res);
      if (url.pathname === "/health" && req.method === "GET") return json(res, 200, { ready: true });
      return json(res, 404, { error: "not_found" });
    } catch (error) {
      diagnostic("handler_failed");
      return json(res, 500, { error: "server_error" });
    }
  });
  await new Promise((resolve, reject) => server.once("error", reject).listen(port, host, resolve));
  issuer ??= `http://${host}:${server.address().port}`;
  diagnostic("ready");
  return { url: issuer, events, close: () => new Promise(resolve => server.close(resolve)) };
}

// Existing command-line entry point used by the signed Desktop preflight.
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const host = process.env.QA_OIDC_HOST || "127.0.0.1";
  const port = Number.parseInt(process.env.QA_OIDC_PORT || "", 10);
  if (!Number.isInteger(port) || port < 1024 || port > 65535) throw new Error("QA_OIDC_PORT must be a loopback TCP port");
  const issuerUrl = process.env.QA_OIDC_ISSUER || `http://${host}:${port}`;
  if (!issuerUrl.startsWith(`http://${host}:${port}`)) throw new Error("QA_OIDC_ISSUER must be this loopback provider");
  const fixture = await startBrowserIssuer({ host, port, issuerUrl, clientId: process.env.QA_OIDC_CLIENT_ID,
    email: process.env.QA_OIDC_EMAIL, redirectOrigin: process.env.QA_OIDC_ALLOWED_REDIRECT_ORIGIN,
    onEvent: event => process.stdout.write(JSON.stringify({ component: "qa_oidc_fixture", event }) + "\n") });
  for (const signal of ["SIGTERM", "SIGINT"]) process.on(signal, async () => { await fixture.close(); process.exit(0); });
}
