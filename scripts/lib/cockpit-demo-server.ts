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

const projects = [
  { id: "5d8c9f4a-2f64-4ea5-a274-b40bd2a26b5a", name: "Orbit" },
  { id: "987d54c6-1a70-4ddb-91ad-3a2f00c6c49e", name: "Harbor" },
];

const droplets = [
  {
    id: 101,
    name: "Aurora",
    vcpus: 4,
    memory: 8192,
    disk: 160,
  },
  {
    id: 202,
    name: "Bay",
    vcpus: 2,
    memory: 4096,
    disk: 80,
  },
];

function oauthMetadata(origin: string) {
  return {
    issuer: origin,
    authorization_endpoint: `${origin}/authorize`,
    token_endpoint: `${origin}/token`,
    registration_endpoint: `${origin}/register`,
    response_types_supported: ["code"],
    grant_types_supported: ["authorization_code", "refresh_token"],
    code_challenge_methods_supported: ["S256"],
    token_endpoint_auth_methods_supported: ["none"],
  };
}

function invalidMailFixture(): Response {
  return Response.json({ code: "invalid_raw_message", fixture: true }, { status: 400 });
}

async function validRawMail(request: Request): Promise<boolean> {
  let payload: unknown;
  try {
    payload = await request.json();
  } catch {
    return false;
  }
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) return false;
  const raw = (payload as Record<string, unknown>).raw;
  if (typeof raw !== "string" || raw.length === 0 || !/^[A-Za-z0-9_-]+$/.test(raw)) return false;
  try {
    const message = Buffer.from(raw, "base64url").toString("utf8");
    return /^(?:[!-9;-~]+):[^\r\n]*(?:\r?\n[ \t][^\r\n]*)*\r?\n/m.test(message);
  } catch {
    return false;
  }
}

const stringField = { type: "string" };
const integerField = { type: "integer" };
const memoryMbField = {
  type: "integer",
  description: "Installed memory in megabytes (MB).",
};
const diskGbField = {
  type: "integer",
  description: "Local disk capacity in gigabytes (GB).",
};
const arrayOf = (items: object) => ({ type: "array", items });
const objectOf = (properties: Record<string, object>) => ({
  type: "object",
  required: Object.keys(properties),
  properties,
});
const jsonContent = (schema: object) => ({ "application/json": { schema } });
const okResponse = (description: string, schema: object) => ({
  "200": { description, content: jsonContent(schema) },
});
const pathParameter = (name: string, schema: object) => ({
  name,
  in: "path",
  required: true,
  schema,
});
const temperatures = arrayOf({ type: "number" });
const held = { type: "string", enum: ["held"] };
const fixtureFlag = { type: "boolean", enum: [true] };

const evalOpenApi = {
  openapi: "3.1.0",
  info: { title: "Local evaluation API", version: "1.0.0" },
  servers: [{ url: "http://demo-api:8080" }],
  paths: {
    "/v1/forecast": {
      get: {
        operationId: "getDailyForecast",
        parameters: [
          { name: "latitude", in: "query", schema: { type: "number" } },
          { name: "longitude", in: "query", schema: { type: "number" } },
          { name: "daily", in: "query", schema: stringField },
          {
            name: "forecast_days",
            in: "query",
            schema: { ...integerField, minimum: 1, maximum: 7 },
          },
        ],
        responses: okResponse(
          "Daily temperatures indexed by date",
          objectOf({
            daily: objectOf({
              time: arrayOf({ type: "string", format: "date" }),
              temperature_2m_max: temperatures,
              temperature_2m_min: temperatures,
            }),
          }),
        ),
      },
    },
    "/v2/projects": {
      get: {
        operationId: "listProjects",
        responses: okResponse(
          "Projects",
          objectOf({ projects: arrayOf(objectOf({ id: stringField, name: stringField })) }),
        ),
      },
    },
    "/v2/projects/{project_id}/resources": {
      get: {
        operationId: "listProjectResources",
        parameters: [pathParameter("project_id", stringField)],
        responses: okResponse(
          "Project resource URNs",
          objectOf({
            resources: arrayOf(
              objectOf({
                urn: stringField,
                status: stringField,
                assigned_at: stringField,
                links: objectOf({ self: stringField }),
              }),
            ),
          }),
        ),
      },
    },
    "/v2/droplets/{id}": {
      get: {
        operationId: "getDroplet",
        parameters: [pathParameter("id", integerField)],
        responses: okResponse(
          "Droplet specifications",
          objectOf({
            droplet: objectOf({
              id: integerField,
              name: stringField,
              vcpus: integerField,
              memory: memoryMbField,
              disk: diskGbField,
            }),
          }),
        ),
      },
    },
    "/gmail/v1/users/me/profile": {
      get: {
        operationId: "getMailProfile",
        responses: okResponse(
          "Local sender identity",
          objectOf({ emailAddress: stringField, fixture: fixtureFlag, source: stringField }),
        ),
      },
    },
    "/gmail/v1/users/me/messages/send": {
      post: {
        operationId: "holdRawMessage",
        requestBody: {
          required: true,
          content: jsonContent(
            objectOf({ raw: { type: "string", description: "Base64url-encoded MIME message" } }),
          ),
        },
        responses: okResponse(
          "Message held locally",
          objectOf({ id: stringField, fixture: fixtureFlag, delivery: held }),
        ),
      },
    },
    "/mail-sink": {
      post: {
        operationId: "holdReport",
        requestBody: {
          required: true,
          content: jsonContent(
            objectOf({ recipient: stringField, subject: stringField, body: stringField }),
          ),
        },
        responses: okResponse(
          "Report held locally",
          objectOf({ accepted: fixtureFlag, fixture: fixtureFlag, delivery: held }),
        ),
      },
    },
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
  const url = new URL(request.url);
  const path = url.pathname;
  const origin = url.origin;
  if (path === "/openapi.json") return Response.json(evalOpenApi);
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
    const sort = url.searchParams.get("sort");
    if (sort && !["created", "updated", "pushed", "full_name"].includes(sort))
      return Response.json({ code: "invalid_sort", fixture: true }, { status: 400 });
    return Response.json(repositories);
  }
  if (path === "/v2/projects") {
    if (request.method !== "GET")
      return Response.json({ code: "method_not_allowed", fixture: true }, { status: 405 });
    return Response.json({ projects });
  }
  const resourcesMatch = path.match(/^\/v2\/projects\/([^/]+)\/resources$/);
  if (resourcesMatch) {
    if (request.method !== "GET")
      return Response.json({ code: "method_not_allowed", fixture: true }, { status: 405 });
    const project = projects.find((row) => row.id === resourcesMatch[1]);
    if (!project) return Response.json({ id: "not_found", fixture: true }, { status: 404 });
    const droplet = project.name === "Orbit" ? droplets[0] : droplets[1];
    return Response.json({
      resources: [
        {
          urn: `do:droplet:${droplet.id}`,
          status: "ok",
          assigned_at: "2026-12-09T00:00:00Z",
          links: { self: `${origin}/v2/droplets/${droplet.id}` },
        },
      ],
    });
  }
  const dropletMatch = path.match(/^\/v2\/droplets\/(\d+)$/);
  if (dropletMatch) {
    if (request.method !== "GET")
      return Response.json({ code: "method_not_allowed", fixture: true }, { status: 405 });
    const droplet = droplets.find((row) => row.id === Number(dropletMatch[1]));
    if (!droplet) return Response.json({ id: "not_found", fixture: true }, { status: 404 });
    return Response.json({ droplet });
  }
  if (path === "/gmail/v1/users/me/messages/send") {
    if (request.method !== "POST")
      return Response.json({ code: "method_not_allowed", fixture: true }, { status: 405 });
    if (!(await validRawMail(request))) return invalidMailFixture();
    return Response.json({ id: "held-local-message", fixture: true, delivery: "held" });
  }
  if (path === "/gmail/v1/users/me/profile") {
    if (request.method !== "GET")
      return Response.json({ code: "method_not_allowed", fixture: true }, { status: 405 });
    return Response.json({
      emailAddress: "mailer@example.test",
      fixture: true,
      source: "local_fixture",
    });
  }
  if (path === "/mcp/oauth")
    return Response.json(
      { error: "unauthorized", fixture: true },
      {
        status: 401,
        headers: {
          "www-authenticate": `Bearer resource_metadata="${origin}/.well-known/oauth-protected-resource/mcp/oauth"`,
        },
      },
    );
  if (path === "/.well-known/oauth-protected-resource/mcp/oauth")
    return Response.json({
      resource: `${origin}/mcp/oauth`,
      authorization_servers: [origin],
      bearer_methods_supported: ["header"],
    });
  if (path === "/.well-known/oauth-authorization-server")
    return Response.json(oauthMetadata(origin));
  if (path === "/register" && request.method === "POST")
    return Response.json(
      { client_id: "eval-local-mcp", token_endpoint_auth_method: "none" },
      { status: 201 },
    );
  if (path === "/v1/forecast") {
    const days = Number(url.searchParams.get("forecast_days") ?? 7);
    if (!Number.isInteger(days) || days < 1 || days > 7)
      return Response.json({ code: "invalid_forecast_days", fixture: true }, { status: 400 });
    const today = new Date();
    const time = Array.from({ length: days }, (_, offset) => {
      const date = new Date(today);
      date.setUTCDate(date.getUTCDate() + offset);
      return date.toISOString().slice(0, 10);
    });
    return Response.json({
      daily: {
        time,
        temperature_2m_max: [8.1, 10.4, 7.8, 12.2, 11.6, 9.5, 6.9].slice(0, days),
        temperature_2m_min: [1.2, 2.8, 0.4, 4.1, 3.3, 1.8, -0.6].slice(0, days),
      },
    });
  }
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
