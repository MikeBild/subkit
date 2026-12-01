import type { OpenAPIHono } from "@hono/zod-openapi";
import { getConversationMcpAppResourceOperation, toHonoRoute } from "../../../api/index.ts";
import type { AppEnv } from "../../openapi.ts";

export function registerConversationMcpAppRoutes(app: OpenAPIHono<AppEnv>): void {
  toHonoRoute(app, getConversationMcpAppResourceOperation);
}
