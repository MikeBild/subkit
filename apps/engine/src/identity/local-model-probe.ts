import { LOCAL_AI_MODEL_PORTS } from "@shared/llm-providers.ts";
import {
  type DiscoveredModelServer,
  isDesktopOpenAiBaseUrl,
  LOCAL_MODEL_SERVER_KEY,
} from "@shared/local-model-server.ts";
import { and, eq } from "drizzle-orm";
import { z } from "zod";
import { currentDeploymentMode, getConfig } from "../config/index.ts";
import type { Db, Executor } from "../db/client.ts";
import { engineSettings } from "../db/schema/index.ts";
import {
  answerCallsTool,
  parseConnectionModelCatalog,
  readModelList,
  toolProbeRequest,
} from "../llm/index.ts";

export const LOCAL_MODEL_SETTING = "local_workspace.model_server";
const MODEL_STARTUP_TIMEOUT_MS = 60_000;
const DISCOVERY_TIMEOUT_MS = 1_500;

export interface ModelServerCapability {
  origin: string;
  model: string | null;
  reachable: boolean;
  tools: boolean;
  checked_at: string;
}

const CapabilitySchema = z.object({
  origin: z.string(),
  model: z.string().nullable(),
  reachable: z.boolean(),
  tools: z.boolean(),
  checked_at: z.string(),
});

async function readModels(origin: string, init: RequestInit, fetcher: typeof fetch) {
  for (const [dialect, path] of [
    ["ollama", "/api/tags"],
    ["openai", "/v1/models"],
  ] as const) {
    if (init.signal?.aborted) break;
    const url = new URL(path, origin);
    try {
      const response = await fetcher(url.href, init);
      if (!response.ok) {
        await response.body?.cancel();
        continue;
      }
      const parsed = parseConnectionModelCatalog(
        dialect,
        await readModelList(response),
        undefined,
        url,
        "local",
      );
      if (parsed.status !== "ok") continue;
      return { models: parsed.models, reachable: true };
    } catch {
      if (init.signal?.aborted) break;
    }
  }
  return { models: [], reachable: false };
}

export async function discoverLocalModelServers(
  fetcher: typeof fetch = fetch,
  hosts: readonly ("localhost" | "host.docker.internal")[] = ["localhost"],
): Promise<DiscoveredModelServer[]> {
  const found = await Promise.all(
    hosts.flatMap((host) =>
      LOCAL_AI_MODEL_PORTS.map(async (port) => {
        const origin = `http://${host}:${port}`;
        const { models } = await readModels(
          origin,
          { signal: AbortSignal.timeout(DISCOVERY_TIMEOUT_MS), redirect: "error" },
          fetcher,
        );
        const model = models[0];
        return model ? [{ origin, model, models }] : [];
      }),
    ),
  );
  return found.flat();
}

export async function probeModelServer(
  origin: string,
  at: Date,
  fetcher: typeof fetch = fetch,
  requestedModel?: string,
): Promise<ModelServerCapability> {
  const base = { origin, checked_at: at.toISOString() };
  const init = {
    signal: AbortSignal.timeout(MODEL_STARTUP_TIMEOUT_MS),
    redirect: "error",
  } as const;
  const { models, reachable } = await readModels(
    origin,
    { ...init, signal: AbortSignal.timeout(DISCOVERY_TIMEOUT_MS) },
    fetcher,
  );
  const model =
    requestedModel === undefined ? models[0] : models.find((name) => name === requestedModel);
  if (!model) return { ...base, model: null, reachable, tools: false };
  const chat = async (body: unknown) => {
    try {
      const response = await fetcher(`${origin}/v1/chat/completions`, {
        ...init,
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(body),
      });
      if (!response.ok) {
        await response.body?.cancel();
        return null;
      }
      return await readModelList(response);
    } catch {
      return null;
    }
  };
  const reply = await chat({
    model,
    messages: [{ role: "user", content: "Reply with OK." }],
    max_tokens: 64,
  });
  const message = z
    .object({
      choices: z
        .array(
          z.object({
            message: z.object({ role: z.literal("assistant"), content: z.string().trim().min(1) }),
          }),
        )
        .nonempty(),
    })
    .safeParse(reply);
  if (!message.success) return { ...base, model: null, reachable, tools: false };
  const tools = answerCallsTool(await chat(toolProbeRequest(model)));
  return { ...base, model, reachable, tools };
}

export async function saveModelServerCapability(
  db: Db,
  capability: ModelServerCapability,
  previous?: ModelServerCapability | null,
): Promise<void> {
  const change = {
    value: capability,
    updated_by: null,
    updated_at: new Date(capability.checked_at),
  };
  if (previous) {
    await db
      .update(engineSettings)
      .set(change)
      .where(and(eq(engineSettings.key, LOCAL_MODEL_SETTING), eq(engineSettings.value, previous)));
    return;
  }
  const insert = db.insert(engineSettings).values({ key: LOCAL_MODEL_SETTING, ...change });
  if (previous === null) await insert.onConflictDoNothing();
  else await insert.onConflictDoUpdate({ target: engineSettings.key, set: change });
}

export async function forgetModelServerCapability(db: Db): Promise<void> {
  await db.delete(engineSettings).where(eq(engineSettings.key, LOCAL_MODEL_SETTING));
}

export async function readModelServerCapability(
  db: Executor,
): Promise<ModelServerCapability | null> {
  const [row] = await db
    .select({ value: engineSettings.value })
    .from(engineSettings)
    .where(eq(engineSettings.key, LOCAL_MODEL_SETTING))
    .limit(1);
  const parsed = CapabilitySchema.safeParse(row?.value);
  return parsed.success ? parsed.data : null;
}

export async function localModelTools(db: Executor, tenantId: string, model: string | null) {
  if (!model || currentDeploymentMode() !== "local_workspace") return null;
  const { api_key, base_url } = getConfig(tenantId).llm.providers.openai;
  if (api_key !== LOCAL_MODEL_SERVER_KEY || !base_url || !isDesktopOpenAiBaseUrl(base_url))
    return null;
  const checked = await readModelServerCapability(db);
  return checked?.model === model && checked.origin === new URL(base_url).origin
    ? checked.tools
    : null;
}
