import { expect, test } from "bun:test";
import { getConfig, installRuntimeConfig } from "../../../config/index.ts";
import { stubProviderHttp } from "../../../test-helpers/provider-http.ts";
import { createAiSettingsTestServer } from "./ai-settings-fixture.ts";

test("dictation sends audio only to the allowed transcription connection", async () => {
  const ctx = await createAiSettingsTestServer("assigned-speech");
  const headers = { authorization: `Bearer ${ctx.apiKey}`, "content-type": "application/json" };
  const previous = getConfig();
  const uploads: unknown[] = [];
  const server = Bun.serve({
    port: 0,
    hostname: "127.0.0.1",
    async fetch(req) {
      const body = await req.formData();
      uploads.push([
        req.method,
        new URL(req.url).pathname,
        req.headers.get("authorization"),
        body.get("model"),
        body.get("file") instanceof Blob,
      ]);
      return Response.json({ text: "Audio received." });
    },
  });
  const direct = stubProviderHttp(() => new Response(null, { status: 403 }));
  try {
    const created = await ctx.request("POST", "", {
      name: "Speech gateway",
      kind: "openai_compatible",
      base_url: `${server.url.origin}/v1`,
      api_key: "test-audio-access",
    });
    expect(created.status).toBe(201);
    const { id } = await created.json();
    const config = structuredClone(previous);
    config.llm.connection_policy = { gateway_id: id };
    installRuntimeConfig(config);
    const role = await fetch(`${ctx.baseUrl}/v1/settings/ai/roles/transcription`, {
      method: "PUT",
      headers,
      body: JSON.stringify({ targets: [{ connection_id: id, model: "team-speech" }] }),
    });
    expect(role.status).toBe(200);
    const status = () => fetch(`${ctx.baseUrl}/v1/speech`, { headers }).then((r) => r.json());
    const record = () =>
      fetch(`${ctx.baseUrl}/v1/speech/transcriptions`, {
        method: "POST",
        headers,
        body: JSON.stringify({ content_type: "audio/webm", content_base64: "GkXfow==" }),
      });
    expect((await status()).transcribers).toEqual(["openai"]);
    const answer = await record();
    expect(await answer.json()).toMatchObject({ text: "Audio received." });
    expect(uploads).toEqual([
      ["POST", "/v1/audio/transcriptions", "Bearer test-audio-access", "team-speech", true],
    ]);
    installRuntimeConfig({
      ...config,
      llm: { ...config.llm, connection_policy: { allowlist: [] } },
    });
    expect((await status()).transcribers).toEqual([]);
    expect((await record()).status).toBe(409);
    expect(uploads).toHaveLength(1);
    expect(direct.calls).toHaveLength(0);
  } finally {
    direct.restore();
    installRuntimeConfig(previous);
    server.stop(true);
    await ctx.cleanup();
  }
}, 30_000);
