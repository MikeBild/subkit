import { checkJsonSchemaContract, compileJsonSchemaContract } from "../json-schema-contract.ts";

export const WEB_SEARCH_OUTPUT_INVALID = "web_search_output_invalid";
export const WEB_SEARCH_OUTPUT_SCHEMA_INVALID = "web_search_output_schema_invalid";
export const WEB_SEARCH_TIMEOUT = "web_search_timeout";
export const WEB_SEARCH_RATE_LIMITED = "web_search_rate_limited";

export type WebSearchWarningCode =
  | typeof WEB_SEARCH_OUTPUT_INVALID
  | typeof WEB_SEARCH_OUTPUT_SCHEMA_INVALID
  | typeof WEB_SEARCH_TIMEOUT
  | typeof WEB_SEARCH_RATE_LIMITED;

export type WebSearchEmptyValue = [] | null;

export interface WebSearchCitation {
  url: string;
  title: string | null;
}

export interface WebSearchResponse {
  text: string;
  citations: WebSearchCitation[];
  searches: number;
  tokens: number;
}

export type WebSearchTransport =
  | { kind: "ok"; response: WebSearchResponse }
  | { kind: "timeout" }
  | { kind: "rate_limited"; retryAfterSeconds?: number };

export interface WebSearchWarning {
  code: WebSearchWarningCode;
  message: string;
}

export interface SettledWebSearch {
  output: unknown;
  citations: WebSearchCitation[];
  searches: number;
  tokens: number;
  warning: WebSearchWarning | null;
}

export type WebSearchSchemaAdmission =
  | { ok: true; empty: WebSearchEmptyValue }
  | {
      ok: false;
      code: "web_search_schema_invalid" | "web_search_schema_rejects_empty";
      message: string;
    };

type JsonObject = Record<string, unknown>;

function isObject(value: unknown): value is JsonObject {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function list(value: unknown): unknown[] {
  return Array.isArray(value) ? value : [];
}

function count(value: unknown): number {
  return typeof value === "number" && Number.isFinite(value) && value > 0 ? value : 0;
}

export function webSearchEmptyValue(schema: JsonObject): WebSearchEmptyValue {
  return schema.type === "array" ? [] : null;
}

export function checkWebSearchSchemaAdmission(schema: JsonObject): WebSearchSchemaAdmission {
  const compiled = compileJsonSchemaContract(schema);
  if (!compiled.ok)
    return {
      ok: false,
      code: "web_search_schema_invalid",
      message: `web_search output_schema is not a valid JSON Schema: ${compiled.error}`,
    };
  const empty = webSearchEmptyValue(schema);
  const check = checkJsonSchemaContract(empty, schema, "output_schema");
  if (check.ok && check.valid) return { ok: true, empty };
  const shown = empty === null ? "null" : "[]";
  const hint =
    empty === null
      ? 'Allow null, for example "type": ["object", "null"].'
      : "Remove minItems or other constraints that forbid an empty list.";
  return {
    ok: false,
    code: "web_search_schema_rejects_empty",
    message: `web_search output_schema must admit the empty value ${shown}, which the step returns when the search fails, times out or is rate-limited. ${hint}`,
  };
}

function citation(url: unknown, title: unknown): WebSearchCitation | null {
  if (typeof url !== "string" || url.trim() === "") return null;
  return { url, title: typeof title === "string" ? title : null };
}

function tokensOf(usage: unknown): number {
  if (!isObject(usage)) return 0;
  return count(usage.input_tokens) + count(usage.output_tokens);
}

export function parseOpenAiWebSearchResponse(body: unknown): WebSearchResponse {
  const output = isObject(body) ? list(body.output) : [];
  const texts: string[] = [];
  const citations: WebSearchCitation[] = [];
  let searches = 0;
  for (const item of output) {
    if (!isObject(item)) continue;
    if (item.type === "web_search_call") searches += 1;
    if (item.type !== "message") continue;
    for (const part of list(item.content)) {
      if (!isObject(part) || part.type !== "output_text" || typeof part.text !== "string") continue;
      texts.push(part.text);
      for (const note of list(part.annotations)) {
        if (!isObject(note) || note.type !== "url_citation") continue;
        const found = citation(note.url, note.title);
        if (found) citations.push(found);
      }
    }
  }
  return {
    text: texts.join(""),
    citations,
    searches,
    tokens: isObject(body) ? tokensOf(body.usage) : 0,
  };
}

export function parseAnthropicWebSearchResponse(body: unknown): WebSearchResponse {
  const content = isObject(body) ? list(body.content) : [];
  const texts: string[] = [];
  const citations: WebSearchCitation[] = [];
  let toolUses = 0;
  for (const block of content) {
    if (!isObject(block)) continue;
    if (block.type === "server_tool_use" && block.name === "web_search") toolUses += 1;
    if (block.type !== "text" || typeof block.text !== "string") continue;
    texts.push(block.text);
    for (const note of list(block.citations)) {
      if (!isObject(note) || note.type !== "web_search_result_location") continue;
      const found = citation(note.url, note.title);
      if (found) citations.push(found);
    }
  }
  const usage = isObject(body) && isObject(body.usage) ? body.usage : {};
  const reported = isObject(usage.server_tool_use)
    ? count(usage.server_tool_use.web_search_requests)
    : 0;
  return {
    text: texts.join(""),
    citations,
    searches: Math.max(reported, toolUses),
    tokens: tokensOf(usage),
  };
}

const TRACKING_PARAM = /^(?:utm_[a-z]+|gclid|fbclid|mc_cid|mc_eid)$/i;

export function normalizeResultUrl(raw: string): string {
  const text = raw.trim();
  let url: URL;
  try {
    url = new URL(text);
  } catch {
    return text;
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") return text;
  url.hash = "";
  for (const key of [...url.searchParams.keys()])
    if (TRACKING_PARAM.test(key)) url.searchParams.delete(key);
  const path = url.pathname.length > 1 ? url.pathname.replace(/\/+$/, "") : url.pathname;
  const query = url.searchParams.toString();
  return `${url.protocol}//${url.host.toLowerCase()}${path}${query ? `?${query}` : ""}`;
}

function uniqueCitations(citations: readonly WebSearchCitation[]): WebSearchCitation[] {
  const seen = new Set<string>();
  const out: WebSearchCitation[] = [];
  for (const entry of citations) {
    const key = normalizeResultUrl(entry.url);
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(entry);
  }
  return out;
}

function jsonText(text: string): string {
  const trimmed = text.trim();
  const fenced = /^```(?:json)?\s*\n([\s\S]*?)\n?```$/i.exec(trimmed);
  return fenced?.[1]?.trim() ?? trimmed;
}

type Parsed = { ok: true; value: unknown } | { ok: false };

function parseJson(text: string): Parsed {
  try {
    return { ok: true, value: JSON.parse(jsonText(text)) };
  } catch {
    return { ok: false };
  }
}

function emptyWith(
  schema: JsonObject,
  warning: WebSearchWarning,
  response: Pick<WebSearchResponse, "searches" | "tokens"> & { citations: WebSearchCitation[] },
): SettledWebSearch {
  return { output: webSearchEmptyValue(schema), ...response, warning };
}

export function settleWebSearch(input: {
  schema: JsonObject;
  maxResults: number;
  transport: WebSearchTransport;
}): SettledWebSearch {
  const { schema, transport } = input;
  if (transport.kind === "timeout")
    return emptyWith(
      schema,
      {
        code: WEB_SEARCH_TIMEOUT,
        message:
          "The web search provider timed out. The step returned its empty value; the next scheduled run tries again.",
      },
      { citations: [], searches: 0, tokens: 0 },
    );
  if (transport.kind === "rate_limited")
    return emptyWith(
      schema,
      {
        code: WEB_SEARCH_RATE_LIMITED,
        message:
          "The web search provider rate-limited the request. The step returned its empty value; the next scheduled run tries again.",
      },
      { citations: [], searches: 0, tokens: 0 },
    );
  const { response } = transport;
  const facts = {
    citations: uniqueCitations(response.citations),
    searches: response.searches,
    tokens: response.tokens,
  };
  const parsed = parseJson(response.text);
  if (!parsed.ok)
    return emptyWith(
      schema,
      {
        code: WEB_SEARCH_OUTPUT_INVALID,
        message: "The web search answer was not valid JSON. The step returned its empty value.",
      },
      facts,
    );
  const check = checkJsonSchemaContract(parsed.value, schema, "output");
  if (!check.ok || !check.valid)
    return emptyWith(
      schema,
      {
        code: WEB_SEARCH_OUTPUT_SCHEMA_INVALID,
        message:
          "The web search answer did not match output_schema. The step returned its empty value.",
      },
      facts,
    );
  const output = Array.isArray(parsed.value)
    ? parsed.value.slice(0, Math.max(0, input.maxResults))
    : parsed.value;
  return { output, ...facts, warning: null };
}

export interface WebSearchRequestInput {
  model: string;
  query: string;
  instructions: string;
  schema: JsonObject;
  maxResults: number;
  allowedDomains: readonly string[];
  maxOutputTokens: number;
}

export interface WebSearchProviderRequest {
  method: "POST";
  path: string;
  body: JsonObject;
}

function searchInstructions(input: WebSearchRequestInput): string {
  const empty = webSearchEmptyValue(input.schema) === null ? "null" : "[]";
  return [
    input.instructions,
    `Search the web, then answer with JSON only that matches this JSON Schema: ${JSON.stringify(input.schema)}.`,
    `Return at most ${input.maxResults} results. When nothing matches, answer ${empty}.`,
  ].join("\n\n");
}

export function openAiWebSearchRequest(input: WebSearchRequestInput): WebSearchProviderRequest {
  const tool: JsonObject = { type: "web_search" };
  if (input.allowedDomains.length > 0)
    tool.filters = { allowed_domains: [...input.allowedDomains] };
  return {
    method: "POST",
    path: "/responses",
    body: {
      model: input.model,
      instructions: searchInstructions(input),
      input: input.query,
      tools: [tool],
      max_output_tokens: input.maxOutputTokens,
    },
  };
}

export function anthropicWebSearchRequest(input: WebSearchRequestInput): WebSearchProviderRequest {
  const tool: JsonObject = {
    type: "web_search_20250305",
    name: "web_search",
    max_uses: Math.max(1, Math.min(input.maxResults, 10)),
  };
  if (input.allowedDomains.length > 0) tool.allowed_domains = [...input.allowedDomains];
  return {
    method: "POST",
    path: "/messages",
    body: {
      model: input.model,
      system: searchInstructions(input),
      messages: [{ role: "user", content: input.query }],
      tools: [tool],
      max_tokens: input.maxOutputTokens,
    },
  };
}
