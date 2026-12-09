import type { z } from "zod";
import { BASIC_CATALOG } from "../catalog/basic.ts";
import type { CatalogDefinition } from "../catalog/define.ts";
import { SUBKIT_CATALOG, SUBKIT_CATALOG_ID } from "../catalog/subkit.ts";
import {
  type AgentMessage,
  AgentMessageSchema,
  type ComponentEnvelope,
  type RendererMessage,
  RendererMessageSchema,
} from "./schema.ts";

export type Result<T, E> =
  | { readonly ok: true; readonly value: T }
  | { readonly ok: false; readonly error: E };

export interface ParseIssue {
  readonly code: "VALIDATION_FAILED" | "INVALID_JSON" | "UNKNOWN_CATALOG" | "UNKNOWN_COMPONENT";
  readonly path: string;
  readonly message: string;
}

export type CatalogRegistry = ReadonlyMap<string, CatalogDefinition>;

export const DEFAULT_CATALOGS: CatalogRegistry = new Map([
  [BASIC_CATALOG.catalogId, BASIC_CATALOG],
  [SUBKIT_CATALOG.catalogId, SUBKIT_CATALOG],
]);

export interface ParseOptions {
  readonly catalogs?: CatalogRegistry;
  readonly catalogIdFor?: (surfaceId: string) => string | undefined;
}

function issuePath(prefix: string, path: readonly PropertyKey[]): string {
  return `${prefix}${path.map((part) => `/${String(part)}`).join("")}`;
}

function fromZod(error: z.ZodError, prefix = ""): ParseIssue {
  const first = error.issues[0];
  return {
    code: "VALIDATION_FAILED",
    path: first ? issuePath(prefix, first.path) : prefix || "/",
    message: first?.message ?? "invalid message",
  };
}

export function validateComponent(
  component: ComponentEnvelope,
  catalogId: string,
  catalogs: CatalogRegistry = DEFAULT_CATALOGS,
  prefix = "",
): ParseIssue | null {
  const resolvedId = component["@catalogId"] ?? catalogId;
  const catalog = catalogs.get(resolvedId);
  if (!catalog)
    return { code: "UNKNOWN_CATALOG", path: prefix, message: `unknown catalog ${resolvedId}` };
  const definition = catalog.components.find((entry) => entry.name === component.component);
  if (!definition)
    return {
      code: "UNKNOWN_COMPONENT",
      path: `${prefix}/component`,
      message: `${component.component} is not in ${resolvedId}`,
    };
  const checked = definition.schema.safeParse(component);
  return checked.success ? null : fromZod(checked.error, prefix);
}

function componentsOf(message: AgentMessage): {
  surfaceId: string;
  catalogId: string | undefined;
  components: readonly ComponentEnvelope[];
  prefix: string;
} | null {
  if ("createSurface" in message)
    return {
      surfaceId: message.createSurface.surfaceId,
      catalogId: message.createSurface.catalogId,
      components: message.createSurface.components ?? [],
      prefix: "/createSurface/components",
    };
  if ("updateComponents" in message)
    return {
      surfaceId: message.updateComponents.surfaceId,
      catalogId: undefined,
      components: message.updateComponents.components,
      prefix: "/updateComponents/components",
    };
  return null;
}

export function validateAgentMessage(
  input: unknown,
  options: ParseOptions = {},
): Result<AgentMessage, ParseIssue> {
  const parsed = AgentMessageSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: fromZod(parsed.error) };
  const message = parsed.data;
  const scope = componentsOf(message);
  if (scope) {
    const catalogs = options.catalogs ?? DEFAULT_CATALOGS;
    const catalogId =
      scope.catalogId ?? options.catalogIdFor?.(scope.surfaceId) ?? SUBKIT_CATALOG_ID;
    for (const [index, component] of scope.components.entries()) {
      const issue = validateComponent(component, catalogId, catalogs, `${scope.prefix}/${index}`);
      if (issue) return { ok: false, error: issue };
    }
  }
  return { ok: true, value: message };
}

export function validateRendererMessage(input: unknown): Result<RendererMessage, ParseIssue> {
  const parsed = RendererMessageSchema.safeParse(input);
  return parsed.success
    ? { ok: true, value: parsed.data }
    : { ok: false, error: fromZod(parsed.error) };
}

function parseJson(text: string): Result<unknown, ParseIssue> {
  try {
    return { ok: true, value: JSON.parse(text) };
  } catch {
    return { ok: false, error: { code: "INVALID_JSON", path: "/", message: "not valid JSON" } };
  }
}

export function parseAgentMessage(
  text: string,
  options: ParseOptions = {},
): Result<AgentMessage, ParseIssue> {
  const json = parseJson(text);
  return json.ok ? validateAgentMessage(json.value, options) : json;
}

export function parseRendererMessage(text: string): Result<RendererMessage, ParseIssue> {
  const json = parseJson(text);
  return json.ok ? validateRendererMessage(json.value) : json;
}

export function serializeAgentMessage(
  message: AgentMessage,
  options: ParseOptions = {},
): Result<string, ParseIssue> {
  const checked = validateAgentMessage(message, options);
  return checked.ok ? { ok: true, value: JSON.stringify(checked.value) } : checked;
}

export function serializeRendererMessage(message: RendererMessage): Result<string, ParseIssue> {
  const checked = validateRendererMessage(message);
  return checked.ok ? { ok: true, value: JSON.stringify(checked.value) } : checked;
}

export function parseAgentStream(
  jsonl: string,
  options: ParseOptions = {},
): Result<AgentMessage[], ParseIssue & { readonly line: number }> {
  const out: AgentMessage[] = [];
  for (const [index, line] of jsonl.split("\n").entries()) {
    if (line.trim() === "") continue;
    const parsed = parseAgentMessage(line, options);
    if (!parsed.ok) return { ok: false, error: { ...parsed.error, line: index + 1 } };
    out.push(parsed.value);
  }
  return { ok: true, value: out };
}
