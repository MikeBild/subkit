import { createRoute, type OpenAPIHono, z } from "@hono/zod-openapi";
import { RUNNER_ROUTE_PATHS } from "@shared/device/runner-wire.ts";
import {
  TAKEOVER_SEALED_FRAME_MAX_BYTES,
  TakeoverAcceptSchema,
  TakeoverViewerIdSchema,
} from "@shared/device/takeover-wire.ts";
import { bodyLimit } from "hono/body-limit";
import { runnerTakeover, takeoverRelay } from "../../devices/index.ts";
import type { AppEnv } from "../openapi.ts";
import {
  CommandParam,
  commandFailures,
  Failure,
  NOT_A_RUNNER,
  runnerOf,
} from "./device-runner-shared.ts";

const takeoverAcceptRoute = createRoute({
  method: "post",
  path: RUNNER_ROUTE_PATHS.takeoverAccept,
  tags: ["device-runner"],
  summary: "Answer a person who opened the takeover in the web Cockpit",
  description:
    "Carries the device's key for this takeover. Images and input are sealed between the device and the web Cockpit; the engine relays them in memory and neither opens nor stores them. The engine hands over the keys, so both sides trust it to pass them on unchanged.",
  request: {
    params: CommandParam,
    body: { required: true, content: { "application/json": { schema: TakeoverAcceptSchema } } },
  },
  responses: {
    200: {
      description: "Key handed on",
      content: { "application/json": { schema: z.object({ ok: z.literal(true) }) } },
    },
    ...commandFailures,
  },
});

const takeoverFrameRoute = createRoute({
  method: "post",
  path: RUNNER_ROUTE_PATHS.takeoverFrame,
  tags: ["device-runner"],
  summary: "Send one sealed image of the page during a takeover",
  description:
    "Only the newest image is kept, in memory, until the web Cockpit took it. Answers 404 when the takeover ended or another window took over.",
  request: {
    params: CommandParam.extend({
      viewer_id: TakeoverViewerIdSchema.openapi({ param: { name: "viewer_id", in: "path" } }),
    }),
    body: {
      required: true,
      content: {
        "application/octet-stream": { schema: z.string().openapi({ format: "binary" }) },
      },
    },
  },
  responses: {
    200: {
      description: "Image handed on",
      content: { "application/json": { schema: z.object({ ok: z.literal(true) }) } },
    },
    ...commandFailures,
    413: {
      description: "The image is too large",
      content: { "application/json": { schema: Failure } },
    },
  },
});

export function registerRunnerTakeoverRoutes(app: OpenAPIHono<AppEnv>): void {
  app.openapi(takeoverAcceptRoute, async (c) => {
    const runner = await runnerOf(c.get("db"), c.get("principal"));
    if (!runner) return c.json(NOT_A_RUNNER, 403);
    const target = await runnerTakeover(c.get("db"), runner, c.req.valid("param").id);
    const { viewer_id, public_key } = c.req.valid("json");
    if (!target || !takeoverRelay.accept(target, viewer_id, public_key))
      return c.json({ code: "takeover_not_found" }, 404);
    return c.json({ ok: true as const }, 200);
  });

  app.use(
    takeoverFrameRoute.getRoutingPath(),
    bodyLimit({
      maxSize: TAKEOVER_SEALED_FRAME_MAX_BYTES,
      onError: (c) => c.json({ code: "frame_too_large" }, 413),
    }),
  );
  app.openapi(takeoverFrameRoute, async (c) => {
    const runner = await runnerOf(c.get("db"), c.get("principal"));
    if (!runner) return c.json(NOT_A_RUNNER, 403);
    const { id, viewer_id } = c.req.valid("param");
    const target = await runnerTakeover(c.get("db"), runner, id);
    if (!target) return c.json({ code: "takeover_not_found" }, 404);
    const sealed = new Uint8Array(await c.req.raw.arrayBuffer());
    if (!takeoverRelay.frame(target, viewer_id, sealed))
      return c.json({ code: "takeover_not_found" }, 404);
    return c.json({ ok: true as const }, 200);
  });
}
