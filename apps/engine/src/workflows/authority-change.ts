import { z } from "@hono/zod-openapi";
import { and, eq } from "drizzle-orm";
import type { Db } from "../db/client.ts";
import { workflowExecutionAuthorities, workflowVersions } from "../db/schema/index.ts";
import { BoundaryGrowthSchema } from "./authority-growth.ts";
import { authorityLive } from "./authority-live.ts";
import { workflowExecutionEnvironment } from "./execution-environment.ts";
import { resolveWorkflowByIdOrSlug } from "./lookup.ts";

export const AuthorityChangeSchema = z
  .object({
    workflow_version_id: z.string().uuid(),
    version: z.number().int(),
    environment: z.enum(["dev", "prod"]),
    growth: z.array(BoundaryGrowthSchema).min(1),
  })
  .strict();

export type AuthorityChange = z.infer<typeof AuthorityChangeSchema>;

export interface AuthorityChangeFacts {
  readonly workflow_version_id: string;
  readonly version: number;
  readonly environment: "dev" | "prod";
  readonly recorded_growth: Record<string, unknown> | null;
  readonly approved: boolean;
}

export function pendingAuthorityChange(facts: AuthorityChangeFacts): AuthorityChange | null {
  if (facts.approved) return null;
  const growth = z
    .array(BoundaryGrowthSchema)
    .safeParse(facts.recorded_growth?.[facts.environment]);
  if (!growth.success || growth.data.length === 0) return null;
  return {
    workflow_version_id: facts.workflow_version_id,
    version: facts.version,
    environment: facts.environment,
    growth: growth.data,
  };
}

export async function readPendingAuthorityChange(
  db: Db,
  subject: {
    readonly tenant_id: string;
    readonly workflow: string;
    readonly environment: "dev" | "prod" | null;
  },
): Promise<AuthorityChange | null> {
  const workflow = await resolveWorkflowByIdOrSlug(db, subject.tenant_id, subject.workflow);
  const versionId = workflow?.current_version_id;
  if (!workflow || !versionId) return null;
  const environment =
    subject.environment ?? (await workflowExecutionEnvironment(db, subject.tenant_id, workflow.id));
  const [version] = await db
    .select({ version: workflowVersions.version, growth: workflowVersions.authority_growth })
    .from(workflowVersions)
    .where(
      and(eq(workflowVersions.tenant_id, subject.tenant_id), eq(workflowVersions.id, versionId)),
    )
    .limit(1);
  if (!version?.growth) return null;
  const [approval] = await db
    .select({ id: workflowExecutionAuthorities.id })
    .from(workflowExecutionAuthorities)
    .where(
      and(
        eq(workflowExecutionAuthorities.tenant_id, subject.tenant_id),
        eq(workflowExecutionAuthorities.workflow_id, workflow.id),
        eq(workflowExecutionAuthorities.workflow_version_id, versionId),
        eq(workflowExecutionAuthorities.execution_environment, environment),
        authorityLive(),
      ),
    )
    .limit(1);
  return pendingAuthorityChange({
    workflow_version_id: versionId,
    version: version.version,
    environment,
    recorded_growth: version.growth,
    approved: approval !== undefined,
  });
}
