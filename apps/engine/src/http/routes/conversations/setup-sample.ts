import { createRoute, type OpenAPIHono, z } from "@hono/zod-openapi";
import { openConversationSetupSampleFinalRun } from "../../../api/index.ts";
import { BadRequestError, NotFoundError } from "../../errors.ts";
import { requireAuth } from "../../middleware/auth.ts";
import { ensurePermission } from "../../middleware/require-permission.ts";
import type { AppEnv } from "../../openapi.ts";
import { conversationLocale } from "./locale.ts";

const route = createRoute({
  method: "post",
  path: "/v1/conversations/{id}/setup-sample/final-run",
  tags: ["conversations"],
  summary: "Save a setup sample and open its final-run card",
  security: [{ bearerAuth: [] }],
  request: { params: z.object({ id: z.string().uuid() }) },
  responses: {
    201: {
      description: "Saved draft with final-run card",
      content: { "application/json": { schema: z.object({ elicitation_id: z.string().uuid() }) } },
    },
  },
});

export function registerSetupSampleRoutes(app: OpenAPIHono<AppEnv>): void {
  app.openapi(route, async (c) => {
    const principal = requireAuth(c);
    await ensurePermission(c, "workflow:write", undefined);
    const result = await openConversationSetupSampleFinalRun({
      db: c.get("db"),
      principal,
      request: c.req.raw,
      conversation_id: c.req.valid("param").id,
      locale: conversationLocale(c.req.header("cookie"), c.req.header("accept-language")),
    });
    if (!result.ok) {
      if (result.reason === "not_found") throw new NotFoundError(result.message);
      throw new BadRequestError(result.message);
    }
    return c.json({ elicitation_id: result.elicitation_id }, 201);
  });
}
