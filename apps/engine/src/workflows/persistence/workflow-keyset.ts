import { sql } from "drizzle-orm";
import {
  catalogGroupKeyColumns,
  type KeyColumn,
  type KeyDirection,
  workflows,
} from "../../db/index.ts";
import type { ListWorkflowsOptions } from "../catalog-view.ts";

type KeysetOptions = Pick<ListWorkflowsOptions, "sort" | "order" | "group_by">;

export function workflowKeyColumns(opts: KeysetOptions): KeyColumn[] {
  const direction: KeyDirection = opts.order === "asc" ? "asc" : "desc";
  const sort: KeyColumn =
    opts.sort === "name"
      ? { expr: sql`lower(${workflows.name})`, direction }
      : opts.sort === "lifecycle"
        ? { expr: workflows.lifecycle, direction }
        : opts.sort === "updated_at"
          ? { expr: workflows.updated_at, direction, cast: "timestamptz" }
          : { expr: workflows.created_at, direction, cast: "timestamptz" };
  const group = opts.group_by === "category" ? catalogGroupKeyColumns(workflows.category) : [];
  return [...group, sort, { expr: workflows.id, direction: "asc", cast: "uuid" }];
}

export function workflowCursorScope(opts: KeysetOptions): string {
  return `workflows:${opts.sort ?? "created_at"}:${opts.order ?? "desc"}:${opts.group_by ?? "none"}`;
}
