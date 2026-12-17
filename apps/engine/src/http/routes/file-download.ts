import { createRoute, type OpenAPIHono, z } from "@hono/zod-openapi";
import { ErrorSchema } from "../../api/index.ts";
import { FILE_DOWNLOAD_PATH, redeemFileDownloadLink } from "../../files/public/stored-files.ts";
import type { AppEnv } from "../openapi.ts";

const TAG = "Files";

const LINK_HEADERS = {
  "cache-control": "no-store",
  "referrer-policy": "no-referrer",
  "x-content-type-options": "nosniff",
  "x-robots-tag": "noindex",
};

const DownloadQuery = z.object({
  token: z
    .string()
    .min(1)
    .max(2048)
    .openapi({ description: "The signed token from a download_file link." }),
});

const linkRefused = {
  description: "The link is not valid, has expired, or no longer matches the stored file.",
  content: { "application/json": { schema: ErrorSchema } },
};

export function registerFileDownloadRoutes(app: OpenAPIHono<AppEnv>): void {
  const route = createRoute({
    method: "get",
    path: FILE_DOWNLOAD_PATH,
    tags: [TAG],
    summary: "Download a stored file through a signed link",
    description:
      "Redeems a short-lived link from the download_file tool. The signed token in the query authorizes the download; no bearer token is needed. The link stops working when it expires, the file changes or is removed, or the account that created it loses access.",
    security: [],
    request: { query: DownloadQuery },
    responses: {
      200: { description: "The original file bytes." },
      403: linkRefused,
      404: linkRefused,
      410: linkRefused,
    },
  });

  app.openapi(route, async (c) => {
    const { token } = c.req.valid("query");
    const outcome = await redeemFileDownloadLink(c.get("db"), token);
    if (!outcome.ok)
      return c.json({ code: outcome.code, message: outcome.message }, outcome.status, LINK_HEADERS);
    return c.body(outcome.body, 200, { ...outcome.headers, ...LINK_HEADERS });
  });
}
