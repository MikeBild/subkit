import { createRoute, type OpenAPIHono, z } from "@hono/zod-openapi";
import {
  createTelegramPairing,
  disconnectTelegramBot,
  findTelegramBot,
  installTelegramBot,
  listTelegramBots,
  TelegramBotApi,
} from "../../chat/index.ts";
import {
  BadRequestError,
  ForbiddenError,
  NotFoundError,
  UnprocessableEntityError,
} from "../errors.ts";
import { requireAuth } from "../middleware/auth.ts";
import { requirePermission } from "../middleware/require-permission.ts";
import type { AppEnv } from "../openapi.ts";

const bot = z.object({ id: z.uuid(), bot_id: z.string(), username: z.string() });
const params = z.object({ botId: z.string().regex(/^\d+$/) });
const json = <T extends z.ZodType>(schema: T) => ({ "application/json": { schema } });
const tags = ["channels"];
export function registerTelegramRoutes(app: OpenAPIHono<AppEnv>): void {
  app.use("/v1/channels/telegram/*", async (c, next) => {
    if (c.req.method === "GET" || (c.req.method === "POST" && c.req.path.endsWith("/pair")))
      return requirePermission("chat_workspace:read")(c, next);
    return requirePermission("chat_workspace:write")(c, next);
  });

  app.openapi(
    createRoute({
      method: "post",
      path: "/v1/channels/telegram/connect",
      tags,
      request: {
        body: {
          required: true,
          content: json(
            z
              .object({
                bot_token: z
                  .string()
                  .max(256)
                  .regex(/^\d+:[A-Za-z0-9_-]+$/)
                  .openapi({ writeOnly: true }),
              })
              .strict(),
          ),
        },
      },
      responses: { 201: { description: "Connected bot", content: json(bot) } },
    }),
    async (c) => {
      const principal = requireAuth(c);
      const { bot_token } = c.req.valid("json");
      const api = new TelegramBotApi(bot_token);
      const me = await api.getMe().catch(() => {
        throw new UnprocessableEntityError(
          "Could not verify the Telegram bot. Check the token and try again.",
        );
      });
      const row = await installTelegramBot(c.get("db"), {
        principal,
        bot_id: String(me.id),
        username: me.username,
        token: bot_token,
      }).catch((err: unknown) => {
        if (err instanceof Error && err.message === "Telegram bot is already installed")
          throw new BadRequestError("Telegram bot is already connected");
        throw err;
      });
      return c.json({ id: row.id, bot_id: row.bot_id, username: row.username }, 201);
    },
  );

  app.openapi(
    createRoute({
      method: "get",
      path: "/v1/channels/telegram/status",
      tags,
      responses: {
        200: {
          description: "Connected workspace bots",
          content: json(z.object({ items: z.array(bot) })),
        },
      },
    }),
    async (c) => {
      const principal = requireAuth(c);
      const bots = await listTelegramBots(c.get("db"), principal.tenant_id);
      return c.json({ items: bots }, 200);
    },
  );

  app.openapi(
    createRoute({
      method: "post",
      path: "/v1/channels/telegram/{botId}/pair",
      tags,
      request: { params },
      responses: {
        201: {
          description: "Personal pairing link",
          content: json(
            z.object({ code: z.string(), deep_link: z.url(), expires_at: z.iso.datetime() }),
          ),
        },
      },
    }),
    async (c) => {
      const principal = requireAuth(c);
      const botId = c.req.param("botId");
      if (principal.kind !== "user")
        throw new ForbiddenError("Personal pairing requires a user account.");
      const bot = await findTelegramBot(c.get("db"), principal.tenant_id, botId);
      if (!bot) throw new NotFoundError("telegram bot");
      const pairing = await createTelegramPairing(c.get("db"), {
        principal,
        bot_id: botId,
        username: bot.username,
      });
      c.header("Cache-Control", "no-store");
      return c.json({ ...pairing, expires_at: pairing.expires_at.toISOString() }, 201);
    },
  );

  app.openapi(
    createRoute({
      method: "delete",
      path: "/v1/channels/telegram/{botId}",
      tags,
      request: { params },
      responses: {
        200: { description: "Disconnected", content: json(z.object({ deleted: z.literal(true) })) },
      },
    }),
    async (c) => {
      const principal = requireAuth(c);
      const botId = c.req.param("botId");
      if (!(await disconnectTelegramBot(c.get("db"), { principal, bot_id: botId })))
        throw new NotFoundError("telegram bot");
      return c.json({ deleted: true as const }, 200);
    },
  );
}
