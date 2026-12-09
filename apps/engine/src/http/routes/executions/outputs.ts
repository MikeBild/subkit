import { createRoute, type OpenAPIHono, z } from "@hono/zod-openapi";
import { ErrorSchema, FileIdSchema } from "../../../api/index.ts";
import { readRequestSource } from "../../../audit/index.ts";
import {
  findExecutionOutputFile,
  findVisibleExecutionRow,
  isSensitivePayload,
} from "../../../execution/index.ts";
import { downloadFile, storedContentHeaders } from "../../../files/index.ts";
import { requireAuth } from "../../middleware/auth.ts";
import { requirePermission } from "../../middleware/require-permission.ts";
import type { AppEnv } from "../../openapi.ts";

const OutputDownloadParams = z.object({
  id: z
    .string()
    .uuid()
    .openapi({ param: { name: "id", in: "path" } }),
  file_id: FileIdSchema.openapi({ param: { name: "file_id", in: "path" } }),
});

const outputDownloadRoute = createRoute({
  method: "get",
  path: "/v1/executions/{id}/outputs/{file_id}/download",
  tags: ["executions"],
  summary: "Download a file a run produced as output",
  description:
    "Streams a file that a step of this run stored as output, with its content type and a Content-Disposition filename. Needs the same access as reading the run; sensitive runs do not serve output files.",
  security: [{ bearerAuth: [] }],
  request: { params: OutputDownloadParams },
  responses: {
    200: {
      description: "The file bytes",
      content: { "application/octet-stream": { schema: z.string().openapi({ format: "binary" }) } },
    },
    404: {
      description: "Run or output file not found",
      content: { "application/json": { schema: ErrorSchema } },
    },
  },
});

export function registerExecutionOutputRoute(app: OpenAPIHono<AppEnv>): void {
  app.use("/v1/executions/:id/outputs/:file_id/download", async (c, next) => {
    const id = c.req.param("id");
    return requirePermission("execution:read", () => ({ type: "execution", id }))(c, next);
  });

  app.openapi(outputDownloadRoute, async (c) => {
    const { id, file_id } = c.req.valid("param");
    const principal = requireAuth(c);
    const db = c.get("db");
    const execution = await findVisibleExecutionRow(db, principal, id);
    if (!execution || isSensitivePayload(execution.input)) {
      return c.json({ code: "not_found", message: "execution not found" }, 404);
    }
    const row = await findExecutionOutputFile(db, principal.tenant_id, execution.id, file_id);
    if (!row) {
      return c.json({ code: "not_found", message: "output file not found" }, 404);
    }
    const stream = await downloadFile(
      db,
      { principal, request_source: readRequestSource(c) },
      row,
      null,
    );
    return c.body(stream, 200, {
      ...storedContentHeaders(row.content_type, row.filename),
      "content-length": String(row.size_bytes),
    });
  });
}
