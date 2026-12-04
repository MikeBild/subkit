import { expect, test } from "bun:test";
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { localTlsOptions } from "../../connectors/local-egress.ts";
import { LocalOAuthScope } from "./local-oauth-scope.ts";

for (const discovery of ["response", "restore"] as const) {
  test(`bug #1028: same-origin OAuth preserves the configured CA after ${discovery}`, async () => {
    const directory = mkdtempSync(join(tmpdir(), "oauth-tls-"));
    let server: ReturnType<typeof Bun.serve> | undefined;
    try {
      execFileSync(
        "openssl",
        [
          "req",
          "-x509",
          "-newkey",
          "rsa:2048",
          "-nodes",
          "-days",
          "1",
          "-subj",
          "/CN=localhost",
          "-addext",
          "subjectAltName=DNS:localhost",
          "-keyout",
          join(directory, "key.pem"),
          "-out",
          join(directory, "cert.pem"),
        ],
        { stdio: "ignore" },
      );
      const cert = readFileSync(join(directory, "cert.pem"), "utf8");
      server = Bun.serve({
        hostname: "localhost",
        port: 0,
        tls: { cert, key: readFileSync(join(directory, "key.pem"), "utf8") },
        fetch: () => Response.json({ access_token: "local-test-token" }),
      });
      const origin = `https://localhost:${server.port}`;
      const resource = { origin: `${origin}/mcp/oauth`, tls: { ca_pem: cert } };
      const scope = new LocalOAuthScope(resource);
      const target = new URL(`${origin}/token`);
      const request = () =>
        fetch(target, {
          keepalive: false,
          tls: localTlsOptions(target, scope.forTarget(target)) ?? {},
        });
      expect(await (await request()).json()).toEqual({ access_token: "local-test-token" });
      const metadata = { resource: resource.origin, authorization_servers: [origin] };
      if (discovery === "response") {
        await scope.observeResponse(
          `${origin}/.well-known/oauth-protected-resource/mcp/oauth`,
          Response.json(metadata),
        );
      } else {
        scope.restore({ authorizationServerUrl: origin, resourceMetadata: metadata });
      }
      expect(await (await request()).json()).toEqual({ access_token: "local-test-token" });
      const otherOrigin = new URL(
        `https://localhost:${target.port === "65535" ? 65534 : Number(target.port) + 1}/token`,
      );
      expect(localTlsOptions(otherOrigin, scope.forTarget(otherOrigin))).toBeNull();
    } finally {
      await server?.stop(true);
      rmSync(directory, { recursive: true, force: true });
    }
  });
}
