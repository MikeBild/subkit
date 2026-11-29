import { describe, expect, test } from "bun:test";
import { answerCallsTool, toolProbeRequest } from "../llm/index.ts";
import { discoverLocalModelServers, probeModelServer } from "./local-model-probe.ts";

const AT = new Date("2026-11-21T10:00:00Z");
const ORIGIN = "http://localhost:11434";

const seen: { path: string; init: RequestInit | undefined }[] = [];

function server(routes: Record<string, (init?: RequestInit) => Response>): typeof fetch {
  return (async (input: string | URL | Request, init?: RequestInit) => {
    const path = new URL(String(input)).pathname;
    seen.push({ path, init });
    const route = routes[path];
    if (!route) throw new TypeError("connection refused");
    return route(init);
  }) as typeof fetch;
}

const json =
  (body: unknown, status = 200) =>
  () =>
    Response.json(body, { status });

const textReply = () =>
  Response.json({ choices: [{ message: { role: "assistant", content: "OK" } }] });
const chat = (tools: () => Response) => (init?: RequestInit) =>
  JSON.parse(String(init?.body)).tools ? tools() : textReply();

describe("a local model server", () => {
  test("names the first valid model even if the server returns incomplete entries", async () => {
    const probe = (list: unknown) =>
      probeModelServer(
        ORIGIN,
        AT,
        server({ "/v1/models": json(list), "/v1/chat/completions": textReply }),
      );
    const list = { data: [{ id: "llama3.2" }, {}, { id: "x" }] };
    expect((await probe(list)).model).toBe("llama3.2");
    for (const none of [null, {}, { data: [] }, { data: [{ id: "" }] }, { data: "x" }])
      expect((await probe(none)).model).toBeNull();
  });

  test("calls tools when the answer carries a tool call", () => {
    expect(
      answerCallsTool({
        choices: [{ message: { tool_calls: [{ function: { name: "ping", arguments: "{}" } }] } }],
      }),
    ).toBe(true);
    for (const none of [
      null,
      { choices: [] },
      { choices: [{ message: { content: "pong" } }] },
      { choices: [{ message: { tool_calls: [] } }] },
      { choices: [{ message: { tool_calls: [{ id: "only-an-id" }] } }] },
      {
        choices: [
          { message: { tool_calls: [{ function: { name: "unknown", arguments: "{}" } }] } },
        ],
      },
      {
        choices: [
          { message: { tool_calls: [{ function: { name: "ping", arguments: "not json" } }] } },
        ],
      },
      {
        choices: [
          {
            message: { tool_calls: [{ function: { name: "ping", arguments: '{"extra":true}' } }] },
          },
        ],
      },
      { choices: [{}] },
    ])
      expect(answerCallsTool(none)).toBe(false);
    expect(toolProbeRequest("m")).toMatchObject({ model: "m", tool_choice: "required" });
  });

  test("the probe tells tools, no tools and unreachable apart", async () => {
    const models = json({ data: [{ id: "llama3.2" }] });
    const withTools = server({
      "/v1/models": models,
      "/v1/chat/completions": chat(
        json({
          choices: [
            { message: { tool_calls: [{ id: "1", function: { name: "ping", arguments: "{}" } }] } },
          ],
        }),
      ),
    });
    seen.length = 0;
    expect(await probeModelServer(ORIGIN, AT, withTools)).toEqual({
      origin: ORIGIN,
      checked_at: "2026-11-21T10:00:00.000Z",
      model: "llama3.2",
      reachable: true,
      tools: true,
    });
    expect(seen.map((call) => call.path)).toEqual([
      "/api/tags",
      "/v1/models",
      "/v1/chat/completions",
      "/v1/chat/completions",
    ]);
    expect(seen[0]?.init?.signal).toBeInstanceOf(AbortSignal);
    expect(seen.every((call) => call.init?.redirect === "error")).toBe(true);
    const sent = seen.at(-1)?.init;
    expect(sent?.method).toBe("POST");
    expect(sent?.headers).toEqual({ "content-type": "application/json" });
    expect(sent?.signal).toBeInstanceOf(AbortSignal);
    expect(JSON.parse(String(sent?.body))).toEqual(toolProbeRequest("llama3.2"));
    const refusedWithCall = server({
      "/v1/models": models,
      "/v1/chat/completions": chat(
        json(
          {
            choices: [
              {
                message: { tool_calls: [{ id: "1", function: { name: "ping", arguments: "{}" } }] },
              },
            ],
          },
          400,
        ),
      ),
    });
    expect(await probeModelServer(ORIGIN, AT, refusedWithCall)).toMatchObject({
      model: "llama3.2",
      tools: false,
    });
    const broken = server({ "/v1/models": () => new Response("not json") });
    expect(await probeModelServer(ORIGIN, AT, broken)).toMatchObject({ reachable: false });
    const withoutTools = server({
      "/v1/models": models,
      "/v1/chat/completions": chat(json({ error: "tools not supported" }, 400)),
    });
    expect(await probeModelServer(ORIGIN, AT, withoutTools)).toMatchObject({
      reachable: true,
      tools: false,
    });
    const noModel = server({ "/v1/models": json({ data: [] }) });
    expect(await probeModelServer(ORIGIN, AT, noModel)).toMatchObject({
      model: null,
      reachable: true,
      tools: false,
    });
    expect(await probeModelServer(ORIGIN, AT, server({}))).toMatchObject({
      reachable: false,
      tools: false,
    });
  });

  test("rejects a listed model that returns an empty answer or echoes the user message", async () => {
    for (const message of [
      { role: "assistant", content: "  " },
      { role: "user", content: "Reply with OK." },
    ]) {
      const local = server({
        "/v1/models": json({ data: [{ id: "displayed" }] }),
        "/v1/chat/completions": json({ choices: [{ message }] }),
      });
      expect(await probeModelServer(ORIGIN, AT, local)).toMatchObject({
        reachable: true,
        model: null,
        tools: false,
      });
    }
  });

  test("reads Ollama's native model list", async () => {
    const ollama = server({
      "/v1/models": json({}, 404),
      "/api/tags": json({ models: [{ name: "llama3.2:latest" }] }),
      "/v1/chat/completions": chat(
        json({
          choices: [
            { message: { tool_calls: [{ id: "1", function: { name: "ping", arguments: "{}" } }] } },
          ],
        }),
      ),
    });
    expect(await probeModelServer(ORIGIN, AT, ollama)).toMatchObject({
      model: "llama3.2:latest",
      reachable: true,
      tools: true,
    });
  });

  test("local setup excludes remote Ollama aliases before sending chat, including on an all-remote server", async () => {
    const aliases = [
      { name: "one", remote_host: "https://remote.example" },
      { name: "two", remote_model: "upstream" },
    ];
    const local = (models: unknown[]) =>
      server({
        "/api/tags": json({ models }),
        "/v1/models": json({ data: [{ id: "one" }, { id: "two" }] }),
        "/v1/chat/completions": chat(textReply),
      });
    seen.length = 0;
    expect(await probeModelServer(ORIGIN, AT, local(aliases), "two")).toMatchObject({
      model: null,
      reachable: true,
    });
    expect(seen.map((r) => r.path)).toEqual(["/api/tags"]);
    expect(
      await probeModelServer(ORIGIN, AT, local([...aliases, { name: "installed" }])),
    ).toMatchObject({ model: "installed" });
  });

  test("checks the selected model and preserves the selection when tools fail", async () => {
    const models = json({ data: [{ id: "first" }, { id: "chosen" }] });
    const local = server({
      "/v1/models": models,
      "/v1/chat/completions": chat(() => new Response("invalid tool output")),
    });
    seen.length = 0;
    expect(await probeModelServer(ORIGIN, AT, local, "chosen")).toMatchObject({
      model: "chosen",
      reachable: true,
      tools: false,
    });
    expect(
      JSON.parse(
        String(seen.find((request) => request.path === "/v1/chat/completions")?.init?.body),
      ),
    ).toMatchObject({ model: "chosen" });
    seen.length = 0;
    expect(await probeModelServer(ORIGIN, AT, local, "missing")).toMatchObject({
      model: null,
      reachable: true,
      tools: false,
    });
    expect(seen.map(({ path }) => path)).toEqual(["/api/tags", "/v1/models"]);
  });

  test("discovers only the preset loopback services and sends no credentials", async () => {
    const fetcher = (async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = new URL(String(input));
      expect(url.hostname).toBe("localhost");
      expect(init?.headers).toBeUndefined();
      expect(init?.redirect).toBe("error");
      if (url.port !== "1234") throw new TypeError("connection refused");
      return Response.json({
        data: [{ id: "local-model" }, { id: "another" }, { id: "local-model" }],
      });
    }) as typeof fetch;
    expect(await discoverLocalModelServers(fetcher)).toEqual([
      { origin: "http://localhost:1234", model: "local-model", models: ["local-model", "another"] },
    ]);
  });
});
