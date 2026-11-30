const tls =
  process.env.TEST_SCHEME === "https"
    ? { cert: Bun.file("/tls/ca.pem"), key: Bun.file("/tls/server.key") }
    : undefined;

async function respond(request: Request): Promise<Response> {
  const url = new URL(request.url);
  if (request.method !== "POST") return Response.json({ path: url.pathname, ok: true });
  const body = await request.json();
  if (body.query) return Response.json({ data: { __typename: "Query" } });
  if (body.id === undefined) return new Response(null, { status: 202 });
  const result =
    body.method === "initialize"
      ? {
          protocolVersion: body.params.protocolVersion,
          capabilities: { tools: {} },
          serverInfo: { name: "service-test", version: "1" },
        }
      : { tools: [{ name: "ping", description: url.href, inputSchema: { type: "object" } }] };
  return Response.json({ jsonrpc: "2.0", id: body.id, result });
}

// bind-wildcard-allowed: the engine connects from a sibling container on the isolated Compose network.
for (const port of [3443, 8081]) Bun.serve({ port, fetch: respond, ...(tls ? { tls } : {}) });
