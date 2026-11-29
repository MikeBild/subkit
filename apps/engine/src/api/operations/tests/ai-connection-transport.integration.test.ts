import { afterAll, beforeAll, expect, test } from "bun:test";
import { mkdtemp, rm } from "node:fs/promises";
import { connect, createServer, type Socket } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { $ } from "bun";
import { createAiSettingsTestServer } from "./ai-settings-fixture.ts";

let context: Awaited<ReturnType<typeof createAiSettingsTestServer>>;
beforeAll(async () => {
  context = await createAiSettingsTestServer("ai-connection-transport");
});
afterAll(async () => {
  await context?.cleanup();
});

test("stores mTLS material as connection secrets and uses it for the normal model-list request", async () => {
  const dir = await mkdtemp(join(tmpdir(), "subkit-ai-mtls-"));
  const sockets = new Set<Socket>();
  const proxy = createServer();
  let server: ReturnType<typeof Bun.serve> | undefined;
  try {
    const openssl = (...args: string[]) => $`openssl ${args}`.cwd(dir).quiet();
    await openssl(
      "req",
      "-x509",
      "-newkey",
      "rsa:2048",
      "-nodes",
      "-keyout",
      "ca.key",
      "-out",
      "ca.pem",
      "-subj",
      "/CN=subkit-ca",
      "-days",
      "1",
    );
    for (const [name, subject] of [
      ["server", "localhost"],
      ["client", "client"],
    ] as const) {
      await openssl(
        "req",
        "-newkey",
        "rsa:2048",
        "-nodes",
        "-keyout",
        `${name}.key`,
        "-out",
        `${name}.csr`,
        "-subj",
        `/CN=${subject}`,
      );
      const extensions =
        name === "server"
          ? "subjectAltName=DNS:localhost\nextendedKeyUsage=serverAuth"
          : "extendedKeyUsage=clientAuth";
      await Bun.write(join(dir, `${name}.ext`), extensions + "\n");
      await openssl(
        "x509",
        "-req",
        "-in",
        `${name}.csr`,
        "-CA",
        "ca.pem",
        "-CAkey",
        "ca.key",
        "-set_serial",
        name === "server" ? "2" : "3",
        "-extfile",
        `${name}.ext`,
        "-out",
        `${name}.pem`,
        "-days",
        "1",
      );
    }
    const read = (name: string) => Bun.file(join(dir, name)).text();
    const [ca, cert, key, clientCert, clientKey] = await Promise.all([
      read("ca.pem"),
      read("server.pem"),
      read("server.key"),
      read("client.pem"),
      read("client.key"),
    ]);
    server = Bun.serve({
      hostname: "127.0.0.1",
      port: 0,
      tls: { ca, cert, key, requestCert: true, rejectUnauthorized: true },
      fetch: () => Response.json({ data: [{ id: "mtls-model" }] }),
    });
    const expectedPeer = `127.0.0.1:${server.port}`;
    const requests: string[] = [];
    proxy.on("connection", (socket) => {
      sockets.add(socket);
      socket.on("error", () => socket.destroy());
      socket.once("data", (data) => {
        const line = data.toString("ascii").split("\r\n")[0] ?? "";
        requests.push(line);
        if (line !== `CONNECT ${expectedPeer} HTTP/1.1`) {
          socket.destroy();
          return;
        }
        const upstream = connect(server!.port!, "127.0.0.1", () => {
          socket.write("HTTP/1.1 200 Connection established\r\n\r\n");
          socket.pipe(upstream).pipe(socket);
        });
        sockets.add(upstream);
        upstream.on("error", () => socket.destroy());
        socket.on("close", () => upstream.destroy());
      });
    });
    await new Promise<void>((resolve) => proxy.listen(0, "127.0.0.1", resolve));
    const address = proxy.address();
    if (!address || typeof address === "string") throw new Error("Missing test proxy port");
    const created = await context.request("POST", "", {
      name: "mTLS",
      kind: "openai_compatible",
      base_url: `https://localhost:${server.port}/v1`,
      transport: {
        proxy_url: `http://localhost:${address.port}`,
        ca_pem: ca,
        client: { certificate_pem: clientCert, key_pem: clientKey },
      },
    });
    expect(created.status).toBe(201);
    const body = await created.text();
    expect(body).not.toContain("-----BEGIN");
    const { id } = JSON.parse(body) as { id: string };
    const list = await context.request("GET");
    expect(list.status).toBe(200);
    expect(await list.text()).not.toContain("-----BEGIN");
    const models = await context.request("GET", `/${id}/models`);
    expect(requests).toContain(`CONNECT ${expectedPeer} HTTP/1.1`);
    expect(models.status).toBe(200);
    expect(await models.json()).toMatchObject({ models: ["mtls-model"] });
    const rebind = await context.request("PATCH", `/${id}`, { base_url: "https://example.org/v1" });
    expect(rebind.status).toBe(422);
    const cleared = await context.request("PATCH", `/${id}`, { transport: { ca_pem: ca } });
    expect(cleared.status).toBe(200);
    expect((await context.request("GET", `/${id}/models`)).status).toBe(502);
    expect((await context.request("DELETE", `/${id}`)).status).toBe(200);
  } finally {
    for (const socket of sockets) socket.destroy();
    proxy.close();
    server?.stop(true);
    await rm(dir, { recursive: true, force: true });
  }
});
