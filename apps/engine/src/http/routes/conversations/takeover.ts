import { randomUUID } from "node:crypto";
import { createRoute, type OpenAPIHono, z } from "@hono/zod-openapi";
import {
  TAKEOVER_SEALED_INPUT_MAX_BYTES,
  TakeoverJoinedSchema,
  TakeoverJoinSchema,
} from "@shared/device/takeover-wire.ts";
import type { Context } from "hono";
import { bodyLimit } from "hono/body-limit";
import { isSessionLive } from "../../../auth/index.ts";
import {
  interactivePersonRefusal,
  turnSurfaceFromClientHeader,
} from "../../../conversations/public/authoring.ts";
import { waitingHandoverOf } from "../../../conversations/public/elicitation.ts";
import type { Db } from "../../../db/index.ts";
import {
  closeHandoverViews,
  deviceIsOnline,
  openHandoverView,
  singleEngineInstance,
  takeoverRelay,
  viewerTakeover,
} from "../../../devices/index.ts";
import { errorFields, logger } from "../../../logging/index.ts";
import { requireAuth } from "../../middleware/auth.ts";
import type { AppEnv } from "../../openapi.ts";
import { streamShutdownSignal } from "../../stream-shutdown.ts";
import { streamTenantSSE } from "../../tenant-stream.ts";

const RECHECK_MS = 5_000;
const REJOIN_MS = 15_000;

const Failure = z
  .object({ code: z.string(), message: z.string().optional() })
  .openapi("TakeoverFailure");
const failure = (description: string) => ({
  description,
  content: { "application/json": { schema: Failure } },
});
const failures = {
  403: failure("Only the signed-in person in the web Cockpit may take over"),
  404: failure("No takeover of this person is waiting in this conversation"),
};

const ConversationParam = z.object({
  id: z
    .string()
    .uuid()
    .openapi({ param: { name: "id", in: "path" } }),
});
const ViewerParam = ConversationParam.extend({
  viewer_id: z
    .string()
    .uuid()
    .openapi({ param: { name: "viewer_id", in: "path" } }),
});
const Ok = z.object({ ok: z.literal(true) });

const openRoute = createRoute({
  method: "post",
  path: "/v1/conversations/{id}/takeover/open",
  tags: ["conversations"],
  summary: "Show the live page of a handover that waits in this conversation",
  description:
    "Starts the live page on the device for the person who owns the conversation and the device. The handover keeps waiting when the page is closed or lost; open it again at any time. Opening it again closes the page that was open before.",
  request: { params: ConversationParam },
  responses: {
    200: {
      description: "The device opens the page; join it with the takeover route",
      content: { "application/json": { schema: z.object({ command_id: z.string() }) } },
    },
    ...failures,
    409: failure("The device is offline, or the step has no live page"),
  },
});

const closeRoute = createRoute({
  method: "post",
  path: "/v1/conversations/{id}/takeover/close",
  tags: ["conversations"],
  summary: "Close the live page and keep the handover waiting",
  request: { params: ConversationParam },
  responses: {
    200: { description: "Closed", content: { "application/json": { schema: Ok } } },
    ...failures,
  },
});

const joinRoute = createRoute({
  method: "post",
  path: "/v1/conversations/{id}/takeover",
  tags: ["conversations"],
  summary: "Open the live page of a waiting browser handover",
  description:
    "For the person who owns the conversation and the device, in a browser session. A second window takes over from the first.",
  request: {
    params: ConversationParam,
    body: { required: true, content: { "application/json": { schema: TakeoverJoinSchema } } },
  },
  responses: {
    200: {
      description: "Joined; open the stream with the returned viewer id",
      content: { "application/json": { schema: TakeoverJoinedSchema } },
    },
    ...failures,
    409: failure("The device is offline, or several engine instances run"),
  },
});

const inputRoute = createRoute({
  method: "post",
  path: "/v1/conversations/{id}/takeover/{viewer_id}/input",
  tags: ["conversations"],
  summary: "Send sealed input to the live page",
  description:
    "The engine hands the message to the device without reading or storing it. Never send a message twice; the device drops repeated ones.",
  request: {
    params: ViewerParam,
    body: {
      required: true,
      content: {
        "application/octet-stream": { schema: z.string().openapi({ format: "binary" }) },
      },
    },
  },
  responses: {
    200: { description: "Handed on", content: { "application/json": { schema: Ok } } },
    ...failures,
    413: failure("The message is too large"),
  },
});

const streamRoute = createRoute({
  method: "get",
  path: "/v1/conversations/{id}/takeover/{viewer_id}/stream",
  tags: ["conversations"],
  summary: "Follow the live page as server-sent events",
  description:
    "Events: `device_key`, `frame` with a sealed image, `ping` and the end of the takeover. The engine relays the images without reading or storing them.",
  request: { params: ViewerParam },
  responses: {
    200: {
      description: "The event stream of this takeover",
      content: { "text/event-stream": { schema: z.string() } },
    },
    ...failures,
  },
});

const handBackRoute = createRoute({
  method: "post",
  path: "/v1/conversations/{id}/takeover/hand-back",
  tags: ["conversations"],
  summary: "Hand the page back to SubKit",
  request: { params: ConversationParam },
  responses: {
    200: { description: "Handed back", content: { "application/json": { schema: Ok } } },
    ...failures,
    409: failure("The device is offline"),
  },
});

const NOT_A_PERSON = { code: "person_required" } as const;
const NOT_FOUND = { code: "takeover_not_found" } as const;

interface Person {
  readonly tenant_id: string;
  readonly user_id: string;
  readonly session_id: string | null;
}

function personOf(c: Context<AppEnv>): Person | null {
  const principal = requireAuth(c);
  const surface = turnSurfaceFromClientHeader(c.req.header("x-subkit-client"));
  return interactivePersonRefusal({ principal, surface, task_run: false }) === null
    ? {
        tenant_id: principal.tenant_id,
        user_id: principal.id,
        session_id: principal.session_id ?? null,
      }
    : null;
}

async function recheck(
  db: Db,
  person: Person,
  conversation_id: string,
  command_id: string,
): Promise<boolean> {
  if (
    person.session_id !== null &&
    !(await isSessionLive(db, person.session_id, person.tenant_id, new Date()))
  )
    return false;
  const target = await viewerTakeover(db, { ...person, conversation_id });
  return target?.command_id === command_id;
}

async function closeAbandonedView(
  db: Db,
  person: Person,
  conversation_id: string,
  command_id: string,
): Promise<void> {
  if (takeoverRelay.watched(command_id)) return;
  const waiting = await waitingHandoverOf(db, { ...person, conversation_id });
  if (!waiting) return;
  const { tool_call_id, card } = waiting;
  await closeHandoverViews(
    db,
    { tenant_id: person.tenant_id, device_id: card.device_id, tool_call_id },
    command_id,
  );
}

export function registerTakeoverRoutes(app: OpenAPIHono<AppEnv>): void {
  app.openapi(openRoute, async (c) => {
    const person = personOf(c);
    if (!person) return c.json(NOT_A_PERSON, 403);
    const db = c.get("db");
    const conversation_id = c.req.valid("param").id;
    const waiting = await waitingHandoverOf(db, { ...person, conversation_id });
    if (!waiting) return c.json(NOT_FOUND, 404);
    const { card, pending, tool_call_id } = waiting;
    if (card.capability !== "browser") return c.json({ code: "no_live_page" }, 409);
    const device = { tenant_id: person.tenant_id, device_id: card.device_id };
    if (!(await deviceIsOnline(db, device))) return c.json({ code: "device_offline" }, 409);
    const command_id = await openHandoverView(db, {
      ...device,
      tool_call_id,
      owner: pending.owner,
      args: pending.args,
      now: new Date(),
    });
    return c.json({ command_id }, 200);
  });

  app.openapi(closeRoute, async (c) => {
    const person = personOf(c);
    if (!person) return c.json(NOT_A_PERSON, 403);
    const db = c.get("db");
    const conversation_id = c.req.valid("param").id;
    const waiting = await waitingHandoverOf(db, { ...person, conversation_id });
    if (!waiting) return c.json(NOT_FOUND, 404);
    await closeHandoverViews(db, {
      tenant_id: person.tenant_id,
      device_id: waiting.card.device_id,
      tool_call_id: waiting.tool_call_id,
    });
    return c.json({ ok: true as const }, 200);
  });

  app.openapi(joinRoute, async (c) => {
    const person = personOf(c);
    if (!person) return c.json(NOT_A_PERSON, 403);
    const db = c.get("db");
    const conversation_id = c.req.valid("param").id;
    const target = await viewerTakeover(db, { ...person, conversation_id });
    if (!target) return c.json(NOT_FOUND, 404);
    if (!(await singleEngineInstance(db, new Date())))
      return c.json({ code: "takeover_unavailable" }, 409);
    const viewer_id = randomUUID();
    const { public_key } = c.req.valid("json");
    if (!takeoverRelay.join(target, { viewer_id, user_id: person.user_id, public_key })) {
      takeoverRelay.end(target.command_id);
      return c.json({ code: "device_offline" }, 409);
    }
    return c.json({ command_id: target.command_id, viewer_id }, 200);
  });

  app.use(
    "/v1/conversations/:id/takeover/:viewer_id/input",
    bodyLimit({
      maxSize: TAKEOVER_SEALED_INPUT_MAX_BYTES,
      onError: (c) => c.json({ code: "input_too_large" }, 413),
    }),
  );
  app.openapi(inputRoute, async (c) => {
    const person = personOf(c);
    if (!person) return c.json(NOT_A_PERSON, 403);
    const { id, viewer_id } = c.req.valid("param");
    const target = await viewerTakeover(c.get("db"), { ...person, conversation_id: id });
    if (!target) return c.json(NOT_FOUND, 404);
    const sealed = new Uint8Array(await c.req.raw.arrayBuffer());
    return takeoverRelay.input(target.command_id, viewer_id, person.user_id, sealed)
      ? c.json({ ok: true as const }, 200)
      : c.json(NOT_FOUND, 404);
  });

  app.openapi(handBackRoute, async (c) => {
    const person = personOf(c);
    if (!person) return c.json(NOT_A_PERSON, 403);
    const conversation_id = c.req.valid("param").id;
    const target = await viewerTakeover(c.get("db"), { ...person, conversation_id });
    if (!target) return c.json(NOT_FOUND, 404);
    return takeoverRelay.handBack(target)
      ? c.json({ ok: true as const }, 200)
      : c.json({ code: "device_offline" }, 409);
  });

  app.openAPIRegistry.registerPath(streamRoute);
  app.get("/v1/conversations/:id/takeover/:viewer_id/stream", async (c) => {
    const person = personOf(c);
    if (!person) return c.json(NOT_A_PERSON, 403);
    const db = c.get("db");
    const conversation_id = c.req.param("id");
    const target = await viewerTakeover(db, { ...person, conversation_id });
    if (!target) return c.json(NOT_FOUND, 404);
    const { command_id } = target;
    c.header("cache-control", "no-store");
    return streamTenantSSE(c, async (stream) => {
      const signal = AbortSignal.any([c.req.raw.signal, streamShutdownSignal()]);
      const check = async () => {
        try {
          if (await recheck(db, person, conversation_id, command_id))
            await stream.writeSSE({ event: "ping", data: "{}" });
          else takeoverRelay.end(command_id);
        } catch {
          takeoverRelay.end(command_id);
        }
      };
      const timer = setInterval(check, RECHECK_MS);
      try {
        const viewer_id = c.req.param("viewer_id");
        for await (const event of takeoverRelay.watch(
          command_id,
          viewer_id,
          person.user_id,
          signal,
        )) {
          const data =
            event.type === "frame"
              ? { sealed: Buffer.from(event.sealed).toString("base64") }
              : event.type === "device_key"
                ? { public_key: event.public_key }
                : {};
          await stream.writeSSE({ event: event.type, data: JSON.stringify(data) });
        }
      } finally {
        clearInterval(timer);
        setTimeout(() => {
          closeAbandonedView(db, person, conversation_id, command_id).catch((error: unknown) => {
            logger.warn({
              module: "conversation",
              action: "handover_view.close_failed",
              msg: "the live page of a waiting handover could not be closed",
              conversation_id,
              ...errorFields(error),
            });
          });
        }, REJOIN_MS).unref();
      }
    });
  });
}
