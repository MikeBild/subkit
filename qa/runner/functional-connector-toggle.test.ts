import { expect, test } from "bun:test";
import { cp, mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

for (const initialSetting of ["allow", "deny"]) {
  for (const failAt of [null, "denied", "reopened"]) {
    test(`bug #1447: toggle restores initial ${initialSetting} after ${failAt ?? "completion"} and cleans its fixtures`, async () => {
      const root = await mkdtemp(join(tmpdir(), "loopback-cleanup-"));
      const id = "operator-blocks-and-reopens-local-connectors-without-restart";
      const sentinel = {
        class: "egress",
        area: "http",
        connector_id: "other",
        operation: "GET http://localhost/other",
        mode: "ask",
      };
      let rules: Record<string, unknown>[] = [sentinel];
      let revision = 0;
      let setting = initialSetting;
      const audit: Record<string, unknown>[] = [];
      let nextId = 0;
      const connectors = new Map<
        string,
        { base_url: string; config: { probe_endpoint: { path: string } } }
      >();
      const cleanups: Record<string, unknown>[][] = [];
      // Only the external Engine boundary is simulated; execute the actual journey and its receivers.
      const server = Bun.serve({
        hostname: "127.0.0.1",
        port: 0,
        async fetch(request) {
          const path = new URL(request.url).pathname.replace("/cockpit/i/test/api", "");
          const body =
            request.method === "POST" || request.method === "PUT"
              ? await request.json().catch(() => ({}))
              : {};
          const json = (value: unknown, status = 200) => Response.json(value, { status });
          if (path === "/v1/identity/local-session")
            return Response.json(
              { installation_id: "test" },
              { headers: { "set-cookie": "session=test" } },
            );
          if (path === "/v1/cockpit/bootstrap") return json({ csrf_token: "test" });
          if (path === "/v1/identity/whoami") return json({ id: "owner" });
          if (path === "/v1/identity/api-keys") return json({ plaintext_key: "synthetic" }, 201);
          if (path === "/v1/identity/users") return json({ id: "reader" }, 201);
          if (path === "/v1/workspace/approval-rules") {
            if (request.method === "PUT") {
              if (body.revision !== revision) return json({ code: "conflict" }, 409);
              const removing =
                rules.some((r) => r.mode === "allow") &&
                !body.rules.some((r: Record<string, unknown>) => r.mode === "allow");
              rules = body.rules;
              revision++;
              if (removing) cleanups.push(structuredClone(rules));
            }
            return json({ tenant_id: "tenant", revision, rules });
          }
          if (path === "/v1/settings/connectors.local_servers") {
            if (request.method === "PUT") {
              setting = body.value;
              audit.push({
                action: "settings.changed",
                resource_id: "connectors.local_servers",
                actor_id: "owner",
                result: "success",
                ts: new Date().toISOString(),
              });
            }
            return json({ value: setting });
          }
          if (path === "/v1/audit-log") return json({ items: audit });
          if (path === "/v1/connectors") {
            const connectorId = String(++nextId);
            connectors.set(connectorId, body);
            return json({ id: connectorId, auth_type: "none" }, 201);
          }
          const match = /^\/v1\/connectors\/([^/]+)(?:\/(test|call))?$/.exec(path);
          if (match) {
            const connectorId = match[1]!;
            if (request.method === "DELETE") {
              connectors.delete(connectorId);
              return json({});
            }
            const connector = connectors.get(connectorId)!;
            const probe = match[2] === "test";
            if (
              !probe &&
              !rules.some(
                (r) =>
                  r.connector_id === connectorId &&
                  r.mode === "allow" &&
                  r.operation === `GET ${connector.base_url}${body.path}`,
              )
            ) {
              return json(
                { code: "approval_required", details: { reason: { class: "egress" } } },
                409,
              );
            }
            if (setting === "deny")
              return json(
                probe
                  ? { ok: false, detail: "private_ip_blocked: localhost" }
                  : { code: "unprocessable_entity", message: "private_ip_blocked: localhost" },
                probe ? 200 : 422,
              );
            if (!probe && !rules.some((r) => r.connector_id === "other")) {
              rules.push(sentinel);
              revision++;
            }
            const upstream = await fetch(
              connector.base_url + (probe ? connector.config.probe_endpoint.path : body.path),
            );
            const payload = await upstream.json();
            return json(
              probe
                ? { ok: true, status: 200 }
                : {
                    status: 200,
                    body: payload,
                    metadata: { connector_id: connectorId, path: body.path },
                  },
            );
          }
          return json({ code: "unexpected_route", path }, 404);
        },
      });
      try {
        await mkdir(join(root, "qa/exploratory"), { recursive: true });
        await mkdir(join(root, "qa/coverage"), { recursive: true });
        await cp(join(import.meta.dir, "../lib"), join(root, "qa/lib"), { recursive: true });
        await cp(join(import.meta.dir, "../exploratory", id), join(root, "qa/exploratory", id), {
          recursive: true,
        });
        await writeFile(
          join(root, "qa/coverage/release-pin.json"),
          JSON.stringify({ commit: "a".repeat(40) }),
        );
        await writeFile(join(root, "qa-commit.txt"), "b".repeat(40));
        await writeFile(join(root, "release.json"), JSON.stringify({ version: "synthetic" }));
        await writeFile(join(root, "launch-secret"), "synthetic");
        await writeFile(
          join(root, "inject.mjs"),
          `
      const original = globalThis.fetch;
      globalThis.fetch = (url, options) => {
        if (String(url).endsWith("/call") && options?.body &&
            JSON.parse(options.body).path === "/qa/${failAt}/call") {
          throw new Error("injected transport failure");
        }
        return original(url, options);
      };
    `,
        );
        const child = Bun.spawn(
          [
            "bun",
            "--preload",
            join(root, "inject.mjs"),
            join(root, "qa/exploratory", id, "journey.mjs"),
          ],
          {
            env: {
              ...process.env,
              QA_BASE: server.url.origin,
              QA_RESULTS: root,
              QA_LOCAL_LAUNCH: join(root, "launch-secret"),
            },
            stdout: "pipe",
            stderr: "pipe",
          },
        );
        const stderr = await new Response(child.stderr).text();
        expect(await child.exited, stderr).toBe(0);
        expect(cleanups).toEqual([[sentinel]]);
        expect(setting).toBe(initialSetting);
        expect(rules).toEqual([sentinel]);
        expect(connectors.size).toBe(0);
        const report = JSON.parse(await readFile(join(root, "attempt.json"), "utf8"));
        expect(report.journey).toBe(id);
        expect(report.provenance).toEqual({
          driver_revision: "b".repeat(40),
          release: { version: "synthetic" },
        });
        if (failAt) {
          expect(report.attempts[0].status).toBe("inconclusive");
          expect(report.attempts[0].error).toContain("injected transport failure");
          return;
        }
        expect(report.attempts[0].observed.audit.items).toHaveLength(2);
        expect(report.attempts[0].observed.consent.denied_hits).toEqual([]);
        expect(report.attempts[0].observed.service_log).toBe(initialSetting === "allow" ? 4 : 2);
        expect(report.attempts[0].status, report.attempts[0].error).toBe(
          initialSetting === "allow" ? "passed" : "failed",
        );
      } finally {
        server.stop(true);
        await rm(root, { recursive: true, force: true });
      }
    }, 15000);
  }
}
