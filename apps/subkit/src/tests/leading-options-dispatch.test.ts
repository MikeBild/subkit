import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

const ENTRY = resolve(import.meta.dir, "..", "index.ts");
const requests: string[] = [];
let server: ReturnType<typeof Bun.serve>;
let home: string;

beforeAll(() => {
  home = mkdtempSync(join(tmpdir(), "subkit-leading-options-"));
  server = Bun.serve({
    hostname: "127.0.0.1",
    port: 0,
    async fetch(req) {
      const url = new URL(req.url);
      requests.push(`${req.method} ${url.pathname}`);
      if (req.method === "POST" && url.pathname === "/v1/settings/ai/connections/fixture/test") {
        const { run } = await req.json();
        return Response.json({
          model: "demo/model:latest",
          context_tokens: null,
          model_max_context_tokens: 4096,
          checks: ["streaming", "tools"],
          estimated_usd: 0,
          max_output_tokens_per_call: 64,
          results: run ? { streaming: true, tools: false } : null,
          suggested_roles: run ? ["summarize", "chat"] : [],
        });
      }
      if (req.method === "POST" && url.pathname === "/v1/settings/ai/connections") {
        const { api_key, ...connection } = await req.json();
        return Response.json(
          { ...connection, has_key: api_key === "fixture-provider-key" },
          { status: 201 },
        );
      }
      if (req.method === "PATCH" && url.pathname === "/v1/settings/ai/connections/fixture") {
        const body = await req.json();
        if (body.name === "Team" && body.api_key === null && !("base_url" in body)) {
          return Response.json({ id: "fixture", name: "Team", has_key: false });
        }
        return new Response(null, { status: 400 });
      }
      if (req.method === "POST" && url.pathname === "/v1/setup") {
        const body = await req.json();
        if (body.llm_provider !== "mock" || body.llm_api_key !== "mock-local-no-external-account")
          return new Response(null, { status: 400 });
        return Response.json({
          tenant_id: "fixture",
          user_id: "fixture",
          api_key: "sk_test",
          api_key_prefix: "sk",
        });
      }
      if (req.method === "GET" && url.pathname === "/v1/settings/llm.provider") {
        return Response.json({
          path: "llm.provider",
          value: "openai",
          meta: { source: "global", scope: "tenant", sensitive: false, kind: "enum" },
        });
      }
      if (
        req.method === "GET" &&
        url.pathname === "/v1/settings/ai/connections/fixture/models" &&
        url.searchParams.get("model") === "demo/model:latest"
      ) {
        return Response.json({
          models: ["demo/model:latest"],
          details: {
            model: "demo/model:latest",
            context_tokens: 4096,
            advertised_tools: true,
            advertised_embeddings: null,
            pricing: null,
          },
        });
      }
      return Response.json({ error: "not_found" }, { status: 404 });
    },
  });
});

afterAll(() => {
  server.stop(true);
  rmSync(home, { recursive: true, force: true });
});

async function subkit(args: string[], stdin?: string) {
  const proc = Bun.spawn(["bun", ENTRY, ...args], {
    env: { ...process.env, HOME: home, NO_COLOR: "1", SUBKIT_ENGINE_URL: "", SUBKIT_API_KEY: "" },
    stdin: stdin === undefined ? "ignore" : new Blob([stdin]),
    stdout: "pipe",
    stderr: "pipe",
  });
  const [stdout, stderr, exitCode] = await Promise.all([
    new Response(proc.stdout).text(),
    new Response(proc.stderr).text(),
    proc.exited,
  ]);
  return { stdout, stderr, exitCode };
}

describe("subkit with options before the subcommand", () => {
  test("resolves nested help and forwards model filters to the selected engine", async () => {
    requests.length = 0;
    const leading = ["--engine-url", `http://127.0.0.1:${server.port}`, "--api-key", "sk_test"];
    const command = [...leading, "ai", "connections", "models"];
    const help = await subkit([...command, "--help"]);
    expect(help.exitCode).toBe(0);
    expect(help.stdout).toContain("--model");
    expect(requests).toEqual([]);
    const info = await subkit([...command, "fixture", "--model", "demo/model:latest"]);
    expect(info.exitCode, info.stderr).toBe(0);
    expect(info.stdout).toContain("Context window (tokens): 4096");
    expect(info.stdout).toContain("Embeddings advertised: unknown");
    expect(requests).toContain("GET /v1/settings/ai/connections/fixture/models");
    const preview = await subkit([
      ...leading,
      "ai",
      "connections",
      "test",
      "fixture",
      "--model",
      "demo/model:latest",
    ]);
    expect(preview.exitCode, preview.stderr).toBe(0);
    expect(preview.stdout).toContain("Model maximum (tokens): 4096");
    expect(preview.stdout).toContain("Allocated context (tokens): unknown");
    expect(preview.stdout).toContain("Tool calls: planned");
    expect(preview.stdout).not.toContain("Suggested for");
    const tested = await subkit([
      ...leading,
      "ai",
      "connections",
      "test",
      "fixture",
      "--model",
      "demo/model:latest",
      "--run",
    ]);
    expect(tested.exitCode, tested.stderr).toBe(0);
    expect(tested.stdout).toContain("Tool calls: failed");
    expect(tested.stdout).toContain("Suggested for summaries and chat.");
    expect(tested.stdout).toContain(
      "For actions in chat, choose a model that passed the tool check.",
    );
  }, 30_000);

  test("lists presets offline and creates connections with the existing settings API", async () => {
    requests.length = 0;
    const catalog = await subkit(["ai", "providers", "--json"]);
    expect(catalog.exitCode, catalog.stderr).toBe(0);
    const items = JSON.parse(catalog.stdout).items as { id: string }[];
    expect(new Set(items.map((item) => item.id)).size).toBe(items.length);
    expect(items.some((item) => item.id === "mock")).toBe(false);
    expect(requests).toEqual([]);
    const command = [
      "--engine-url",
      `http://127.0.0.1:${server.port}`,
      "--api-key",
      "sk_test",
      "ai",
      "connections",
      "add",
      "--json",
    ];
    for (const flags of [
      ["--preset", "missing"],
      ["--preset", "ollama", "--kind", "openai"],
      ["--preset", "other-openai"],
      ["--preset", "openai", "--base-url", "https://example.com"],
    ]) {
      const result = await subkit([...command, ...flags]);
      expect(result.exitCode).not.toBe(0);
    }
    expect(requests).toEqual([]);
    const ollama = await subkit([...command, "--preset", "ollama"]);
    expect(JSON.parse(ollama.stdout)).toEqual({
      name: "Ollama",
      kind: "ollama",
      base_url: "http://localhost:11434",
      has_key: false,
    });
    const native = await subkit([...command, "--preset", "openai"], "fixture-provider-key\n");
    expect(JSON.parse(native.stdout)).toEqual({ name: "OpenAI", kind: "openai", has_key: true });
    const hosted = await subkit(
      [...command, "--preset", "hostinger", "--name", "Team"],
      "fixture-provider-key\n",
    );
    expect(JSON.parse(hosted.stdout)).toEqual({
      name: "Team",
      kind: "openai_compatible",
      base_url: "https://router.hostinger.com/v1",
      has_key: true,
    });
    const custom = await subkit([
      ...command,
      "--name",
      "Proxy",
      "--kind",
      "anthropic_compatible",
      "--base-url",
      "https://example.com/v1",
    ]);
    expect(JSON.parse(custom.stdout)).toEqual({
      name: "Proxy",
      kind: "anthropic_compatible",
      base_url: "https://example.com/v1",
      has_key: false,
    });
    expect(requests).toEqual(Array(4).fill("POST /v1/settings/ai/connections"));
  }, 30_000);

  test("explains explicit test mode and skips the provider key at bootstrap", async () => {
    const command = [
      "init",
      "--engine-url",
      `http://127.0.0.1:${server.port}`,
      "--token",
      "fixture",
      "--admin-email",
      "admin@example.com",
      "--tenant-name",
      "Fixture",
      "--llm-provider",
      "mock",
    ];
    for (const extra of [[], ["--llm-api-key", "unused-key"]]) {
      const result = await subkit([...command, ...extra]);
      expect(result.exitCode, result.stderr).toBe(0);
      expect(result.stdout).toContain("AI test mode is active. SubKit replies with sample text.");
    }
  }, 30_000);

  test("applies a partial connection edit through the engine client", async () => {
    const result = await subkit([
      "--engine-url",
      `http://127.0.0.1:${server.port}`,
      "--api-key",
      "sk_test",
      "ai",
      "connections",
      "edit",
      "fixture",
      "--name",
      "Team",
      "--remove-key",
      "--json",
    ]);
    expect(result.exitCode, result.stderr).toBe(0);
    expect(JSON.parse(result.stdout)).toMatchObject({
      id: "fixture",
      name: "Team",
      has_key: false,
    });
  }, 30_000);

  test("applies the options to the subcommand and never starts a conversation", async () => {
    requests.length = 0;
    const engineUrl = `http://127.0.0.1:${server.port}`;
    const r = await subkit([
      "--engine-url",
      engineUrl,
      "--api-key",
      "sk_test",
      "settings",
      "get",
      "llm.provider",
      "--json",
    ]);
    expect(r.exitCode).toBe(0);
    expect(r.stdout).toContain('"openai"');
    expect(requests).toContain("GET /v1/settings/llm.provider");
    expect(requests.some((line) => line.includes("/conversations"))).toBe(false);
  }, 30_000);
});
