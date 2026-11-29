import { expect, test } from "bun:test";
import { LAUNCH_SECRET_HEADER, LOCAL_WORKSPACE_PATHS } from "@shared/device/local-launch.ts";
import { parseFinishInput } from "../shared/local/local-workspace-model.ts";
import { LocalLauncher } from "./local-workspace-launcher.ts";

const model = { kind: "model", origin: "http://localhost:11434" } as const;
const provider = { kind: "provider", provider: "openai", key: "test" } as const;

function launcher(body: unknown, status = 200) {
  return new LocalLauncher({ port: 47000, launchSecret: "fixture" }, () => ({
    fetch: async () => Response.json(body, { status }),
  }));
}

test("local setup requires a reachable chat model, including on older engines", async () => {
  for (const body of [{}, { reachable: true, model: " " }, { reachable: false, model: "local" }]) {
    expect(await launcher(body).storeAi(model)).toEqual({
      accepted: false,
      error: "modelUnavailable",
    });
  }
  expect(
    await launcher({ reachable: true, model: "different" }).storeAi({ ...model, model: "chosen" }),
  ).toEqual({
    accepted: false,
    error: "modelUnavailable",
  });
  expect(await launcher({ reachable: true, model: "local", tools: false }).storeAi(model)).toEqual({
    accepted: true,
    tools: false,
  });
});

test("setup distinguishes rejected keys, provider failures and local model failures", async () => {
  expect(await launcher({ code: "llm_key_rejected" }, 422).storeAi(provider)).toEqual({
    accepted: false,
    error: "keyRejected",
  });
  expect(await launcher({ code: "llm_provider_unreachable" }, 502).storeAi(provider)).toEqual({
    accepted: false,
    error: "providerUnavailable",
  });
  expect(await launcher({ code: "llm_model_unavailable" }, 422).storeAi(model)).toEqual({
    accepted: false,
    error: "modelUnavailable",
  });
});

test("discovery uses the launcher endpoint and setup stores the explicitly selected model", async () => {
  const origin = "http://localhost:1234";
  const listed = { origin, model: "one", models: ["one", "two"] };
  const bridge = new LocalLauncher({ port: 47000, launchSecret: "fixture" }, () => ({
    fetch: async (url, init) => {
      expect(url).toBe(`http://127.0.0.1:47000${LOCAL_WORKSPACE_PATHS.ai_access}`);
      expect(new Headers(init?.headers).get(LAUNCH_SECRET_HEADER)).toBe("fixture");
      if (init?.method === "GET")
        return Response.json({
          servers: [listed, { ...listed, origin: "https://external.invalid" }],
        });
      expect(JSON.parse(String(init?.body))).toEqual({
        kind: "model_server",
        origin,
        model: "two",
      });
      return Response.json({ reachable: true, model: "two", tools: true });
    },
  }));
  expect(await bridge.discoverModels()).toEqual([listed]);
  const finish = parseFinishInput({ name: "Anna", ai: { kind: "model", origin, model: "two" } });
  if (!finish?.ai) throw new Error("expected model");
  expect(await bridge.storeAi(finish.ai)).toEqual({ accepted: true, tools: true });
  expect(
    parseFinishInput({ name: "Anna", ai: { kind: "model", origin, model: "bad\nmodel" } }),
  ).toBeNull();
  expect(await launcher({}, 404).discoverModels()).toBeNull();
  expect(await launcher({ servers: [] }).discoverModels()).toEqual([]);
});
