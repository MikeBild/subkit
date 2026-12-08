const contacts = [
  {
    id: "contact-jana",
    name: "Jana Kruger",
    email: "jana.krueger@nordhafen.example",
    status: "active",
  },
  {
    id: "contact-tim",
    name: "Tim Becker",
    email: "tim.becker@rheinfracht.example",
    status: "pending",
  },
  {
    id: "contact-sara",
    name: "Sara Yilmaz",
    email: "sara.yilmaz@ostwind-handel.example",
    status: "active",
  },
];
const orders = [
  { id: "order-alpha", customer: "Jana Kruger", total: 129.5, currency: "EUR", status: "paid" },
  { id: "order-beta", customer: "Tim Becker", total: 42, currency: "EUR", status: "open" },
];

const repositories = [
  { name: "beacon", stargazers_count: 741 },
  { name: "fable", stargazers_count: 104 },
  { name: "atlas", stargazers_count: 982 },
  { name: "delta", stargazers_count: 318 },
  { name: "compass", stargazers_count: 526 },
  { name: "ember", stargazers_count: 207 },
];

const repositoryOpenApi = {
  openapi: "3.1.0",
  info: { title: "Local eval repository API", version: "1.0.0" },
  servers: [{ url: "http://demo-api:8080" }],
  paths: {
    "/orgs/eval-org/repos": {
      get: {
        operationId: "listEvalOrgRepositories",
        summary: "List eval-org repositories",
        parameters: [
          {
            name: "sort",
            in: "query",
            required: false,
            schema: { type: "string", enum: ["created", "updated", "pushed", "full_name"] },
          },
          {
            name: "per_page",
            in: "query",
            required: false,
            schema: { type: "integer", maximum: 100 },
          },
        ],
        responses: {
          "200": {
            description: "Repository rows in provider order; callers sort by stargazers_count",
            content: {
              "application/json": {
                schema: {
                  type: "array",
                  items: {
                    type: "object",
                    required: ["name", "stargazers_count"],
                    properties: {
                      name: { type: "string" },
                      stargazers_count: { type: "integer" },
                    },
                  },
                },
              },
            },
          },
        },
      },
    },
  },
};

export async function demoResponse(request: Request): Promise<Response> {
  const path = new URL(request.url).pathname;
  if (path === "/openapi.json") return Response.json(repositoryOpenApi);
  if (path === "/health") return Response.json({ status: "ok", fixture: true });
  if (path === "/users") return Response.json({ users: contacts });
  if (path === "/contacts")
    return Response.json({ items: contacts, contacts, total: contacts.length });
  if (path === "/orders") return Response.json({ items: orders, orders, total: orders.length });
  if (path === "/report")
    return Response.json({
      title: "Weekly sales report",
      contacts: contacts.length,
      orders: orders.length,
      revenue: 171.5,
      currency: "EUR",
    });
  if (path === "/orgs/eval-org/repos") {
    if (request.method !== "GET")
      return Response.json({ code: "method_not_allowed", fixture: true }, { status: 405 });
    const sort = new URL(request.url).searchParams.get("sort");
    if (sort && !["created", "updated", "pushed", "full_name"].includes(sort))
      return Response.json({ code: "invalid_sort", fixture: true }, { status: 400 });
    return Response.json(repositories);
  }
  if (path === "/v1/forecast")
    return Response.json({
      daily: {
        time: [
          "2026-12-09",
          "2026-12-10",
          "2026-12-11",
          "2026-12-12",
          "2026-12-13",
          "2026-12-14",
          "2026-12-15",
        ],
        temperature_2m_max: [8.1, 10.4, 7.8, 12.2, 11.6, 9.5, 6.9],
        temperature_2m_min: [1.2, 2.8, 0.4, 4.1, 3.3, 1.8, -0.6],
      },
    });
  if (path === "/mail-sink")
    return Response.json({ accepted: true, fixture: true, delivery: "held" });
  if (path === "/fail")
    return Response.json(
      { code: "demo_failure", message: "Status service unavailable" },
      { status: 503 },
    );
  if (path === "/v1/chat/completions" && request.method === "POST")
    return Response.json({
      id: "chatcmpl-demo",
      object: "chat.completion",
      model: "gpt-5.6-sol",
      fixture: true,
      choices: [
        {
          index: 0,
          finish_reason: "stop",
          message: {
            role: "assistant",
            content:
              "Two delivery notices are open: Jana Kruger (EUR 129.50, paid) and Tim Becker (EUR 42.00, open). Release the shipment for Tim Becker only after payment arrives.",
          },
        },
      ],
      usage: { prompt_tokens: 96, completion_tokens: 48, total_tokens: 144 },
    });
  if (path === "/echo") {
    const raw = await request.text();
    let body: unknown = raw;
    try {
      body = JSON.parse(raw);
    } catch {}
    return Response.json({ accepted: true, fixture: true, method: request.method, body });
  }
  return Response.json({ code: "not_found", fixture: true }, { status: 404 });
}

if (import.meta.main) {
  Bun.serve({
    port: Number(Bun.env.DEMO_API_PORT ?? "8080"),
    hostname: "0.0.0.0",
    fetch: demoResponse,
  });
}
