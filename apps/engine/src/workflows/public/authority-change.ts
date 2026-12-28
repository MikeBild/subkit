import { z } from "@hono/zod-openapi";
import { type BoundaryGrowth, BoundaryGrowthSchema } from "../authority-growth.ts";

export { authorityLive } from "../authority-live.ts";
export type { BoundaryGrowth };

type Environment = "dev" | "prod";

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
  readonly recorded_growth: Record<string, unknown> | null;
  readonly approved_environments: readonly Environment[];
}

function growthFor(facts: AuthorityChangeFacts, environment: Environment): BoundaryGrowth[] {
  if (facts.approved_environments.includes(environment)) return [];
  const growth = z.array(BoundaryGrowthSchema).safeParse(facts.recorded_growth?.[environment]);
  return growth.success ? growth.data : [];
}

export function pendingAuthorityChange(
  facts: AuthorityChangeFacts,
  requested: Environment | null,
): AuthorityChange | null {
  const candidates = (requested ? [requested] : (["dev", "prod"] as const)).flatMap(
    (environment) => {
      const growth = growthFor(facts, environment);
      return growth.length > 0 ? [{ environment, growth }] : [];
    },
  );
  const [only] = candidates;
  if (!only || candidates.length > 1) return null;
  return {
    workflow_version_id: facts.workflow_version_id,
    version: facts.version,
    environment: only.environment,
    growth: only.growth,
  };
}
