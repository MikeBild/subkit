import { afterAll, beforeAll, expect, test } from "bun:test";
import { execFileSync } from "node:child_process";
import type { components } from "@cli-core/engine-api/openapi.d.ts";
import { pollUntil } from "../e2e/_helpers/poll.ts";
import {
  compose,
  composeDown,
  type DockerEnv,
  dockerApi,
  dockerBoot,
  subkitDocker,
} from "./_harness.ts";

type Schemas = components["schemas"];
const model = "qwen2.5:0.5b";
const image =
  "ollama/ollama:0.9.6@sha256:f478761c18fea69b1624e095bce0f8aab06825d09ccabcd0f88828db0df185ce";
let workspace: DockerEnv;
let container: string | undefined;

beforeAll(async () => {
  workspace = await dockerBoot();
  const engine = compose(["ps", "-q", "engine"]);
  expect(engine.status).toBe(0);
  const id = engine.stdout.trim();
  expect(id).toMatch(/^[a-f0-9]{12,64}$/);
  container = execFileSync(
    "docker",
    [
      "run",
      "-d",
      "--rm",
      "--network",
      `container:${id}`,
      "--memory=2g",
      "-e",
      "OLLAMA_NUM_PARALLEL=1",
      "-e",
      "OLLAMA_HOST=127.0.0.1:11434",
      image,
    ],
    { encoding: "utf8", timeout: 300_000 },
  ).trim();
  const sidecar = container;
  await pollUntil(
    () => Bun.spawnSync(["docker", "exec", sidecar, "ollama", "list"]).exitCode === 0,
    { label: "Ollama listening on engine loopback" },
  );
  execFileSync("docker", ["exec", sidecar, "ollama", "pull", model], {
    stdio: "ignore",
    timeout: 300_000,
  });
}, 900_000);

afterAll(() => {
  try {
    if (container)
      execFileSync("docker", ["stop", container], { stdio: "ignore", timeout: 30_000 });
  } finally {
    composeDown();
  }
});

test("discover Ollama, check its model, and use the assigned model in the first chat", async () => {
  const path = "/v1/settings/ai/connections";
  const found = await dockerApi<Schemas["LocalAiModels"]>(
    workspace,
    "POST",
    "/v1/settings/ai/local-models",
  );
  expect(found.status).toBe(200);
  const server = found.body.servers.find(
    (s) => s.models.includes(model) && new URL(s.origin).hostname === "localhost",
  );
  expect(server).toBeDefined();
  if (!server) throw new Error("Ollama model was not discovered");
  const created = await dockerApi<Schemas["AiConnection"]>(workspace, "POST", path, {
    name: "Ollama",
    kind: "ollama",
    base_url: server.origin,
  });
  expect(created.status).toBe(201);
  const command = ["ai", "connections", "test", created.body.id, "--model", model, "--json"];
  const preview = await subkitDocker(workspace, command);
  expect(preview.exitCode, preview.stderr).toBe(0);
  expect(JSON.parse(preview.stdout)).toMatchObject({ estimated_usd: 0, results: null });
  const result = await subkitDocker(workspace, [...command, "--run"], { timeout: 390_000 });
  expect(result.exitCode, result.stderr).toBe(0);
  const report = JSON.parse(result.stdout) as Schemas["AiConnectionTestReport"];
  expect(report.results?.streaming, result.stdout).toBe(true);
  expect(typeof report.results?.tools).toBe("boolean");
  expect(typeof report.results?.strict_json).toBe("boolean");
  expect(report.context_tokens, "The pinned server omits context_length in /api/ps").toBeNull();
  expect(report.model_max_context_tokens).toBeGreaterThan(0);
  const stored = await dockerApi<Schemas["AiConnections"]>(workspace, "GET", path);
  expect(stored.body.items.find((s) => s.id === created.body.id)?.last_test_result).toEqual(report);
  const target = { connection_id: created.body.id, model };
  const assigned = await subkitDocker(workspace, [
    "ai",
    "roles",
    "set",
    "chat",
    `${target.connection_id}/${model}`,
    "--json",
  ]);
  expect(assigned.exitCode, assigned.stderr).toBe(0);
  expect(JSON.parse(assigned.stdout)).toEqual({ role: "chat", targets: [target] });
  const list = await subkitDocker(workspace, ["ai", "roles", "list", "--json"]);
  expect(list.exitCode, list.stderr).toBe(0);
  expect(JSON.parse(list.stdout).items).toContainEqual({ ...target, role: "chat", kind: "ollama" });
  const chat = await dockerApi<Schemas["ConversationRunOutcome"]>(
    workspace,
    "POST",
    "/v1/conversations",
    {
      title: "First local chat",
      initial_message: "Say hello in one short sentence.",
    },
    AbortSignal.timeout(180_000),
  );
  expect(chat.status).toBe(201);
  const detail = await dockerApi<Schemas["ConversationDetail"]>(
    workspace,
    "GET",
    `/v1/conversations/${chat.body.conversation.id}`,
  );
  expect(detail.status).toBe(200);
  const answer = detail.body.messages.find((m) => m.role === "assistant" && m.model === model);
  expect(answer?.parts).toContainEqual(
    expect.objectContaining({ type: "text", text: expect.stringMatching(/\S/) }),
  );
  // allow-wall-clock: the container records the completion time on its own real clock.
  const from = new Date(Date.now() - 60 * 60 * 1000).toISOString();
  const stats = await dockerApi<Schemas["StatsLlmResponse"]>(
    workspace,
    "GET",
    `/v1/stats/llm?bucket=hour&from=${from}&group_by=model&flow=converse&result=success&model=${encodeURIComponent(model)}`,
  );
  expect(stats.status).toBe(200);
  expect(stats.body.cost).toMatchObject({
    currency: "USD",
    amount: 0,
    unpriced_calls: 0,
    rates_basis: "recorded",
  });
  expect(stats.body.groups[0]).toMatchObject({
    key: { model },
    cost: { amount: 0, unpriced_calls: 0 },
  });
}, 600_000);
