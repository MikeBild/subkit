import { z } from "@hono/zod-openapi";

export const FacetsFlagSchema = z
  .enum(["true", "false"])
  .optional()
  .describe(
    "Pass `true` to add `facets` with counts per state and per category (and per source where offered). Each facet counts over the q-filtered set and ignores its own filter.",
  );

export const CollectionCursorSchema = z
  .string()
  .min(1)
  .max(2048)
  .optional()
  .describe(
    "Opaque `next_cursor` of the previous page, passed back verbatim with the same q, filters, sort and order. When set, offset is ignored.",
  );

export const NextCursorSchema = z
  .string()
  .nullable()
  .describe("Cursor for the next page; null on the last page.");

export const CountRecordSchema = z.record(z.string(), z.number().int().nonnegative());

export function stateFacetSchema<S extends string>(states: readonly [S, ...S[]]) {
  const shape = Object.fromEntries(
    ["all", ...states].map((key) => [key, z.number().int().nonnegative()]),
  ) as Record<"all" | S, z.ZodNumber>;
  return z.object(shape);
}
