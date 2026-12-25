import { checkJsonSchemaContract } from "../json-schema-contract.ts";

export const WEB_SEARCH_OUTPUT_INVALID = "web_search_output_invalid";
export const WEB_SEARCH_OUTPUT_SCHEMA_INVALID = "web_search_output_schema_invalid";
export const WEB_SEARCH_TIMEOUT = "web_search_timeout";
export const WEB_SEARCH_RATE_LIMITED = "web_search_rate_limited";

export type WebSearchWarningCode =
  | typeof WEB_SEARCH_OUTPUT_INVALID
  | typeof WEB_SEARCH_OUTPUT_SCHEMA_INVALID
  | typeof WEB_SEARCH_TIMEOUT
  | typeof WEB_SEARCH_RATE_LIMITED;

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

function emptyValueOf(schema: JsonObject): [] | null {
  return schema.type === "array" ? [] : null;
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
  return { output: emptyValueOf(schema), ...response, warning };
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
  const empty = emptyValueOf(input.schema) === null ? "null" : "[]";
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

export type WebSearchProvider = "openai" | "anthropic";

export const WEB_SEARCH_CONNECTION_MISSING = "web_search_connection_missing";
export const WEB_SEARCH_CAPABILITY_MISSING = "web_search_capability_missing";
export const WEB_SEARCH_PROVIDER_ERROR = "web_search_provider_error";
export const WEB_SEARCH_DEFAULT_MAX_RESULTS = 10;
export const WEB_SEARCH_MAX_RESULTS = 50;
export const WEB_SEARCH_DEFAULT_TIMEOUT_MS = 120_000;

export function webSearchProviderFor(kind: string): WebSearchProvider | null {
  return kind === "openai" || kind === "anthropic" ? kind : null;
}

export function webSearchConnectionGap(
  connection: string,
  found: { name: string; kind: string } | null,
): { code: string; message: string } | null {
  if (!found)
    return {
      code: WEB_SEARCH_CONNECTION_MISSING,
      message: `The web_search step names the AI connection "${connection}", which does not exist in this workspace. Connect an OpenAI or Anthropic model under Settings › AI and name it in the step's connection.`,
    };
  if (webSearchProviderFor(found.kind)) return null;
  return {
    code: WEB_SEARCH_CAPABILITY_MISSING,
    message: `The AI connection "${found.name}" (${found.kind}) cannot search the web. Connect an OpenAI or Anthropic model, which offer web search, and name it in the step's connection.`,
  };
}

export function webSearchRequest(
  provider: WebSearchProvider,
  input: WebSearchRequestInput,
): WebSearchProviderRequest {
  return provider === "openai" ? openAiWebSearchRequest(input) : anthropicWebSearchRequest(input);
}

export function parseWebSearchResponse(
  provider: WebSearchProvider,
  body: unknown,
): WebSearchResponse {
  return provider === "openai"
    ? parseOpenAiWebSearchResponse(body)
    : parseAnthropicWebSearchResponse(body);
}

export function webSearchUsage(body: unknown): { input_tokens: number; output_tokens: number } {
  const usage = isObject(body) && isObject(body.usage) ? body.usage : {};
  return { input_tokens: count(usage.input_tokens), output_tokens: count(usage.output_tokens) };
}

export type WebSearchHttpOutcome =
  | { kind: "transport"; transport: WebSearchTransport }
  | { kind: "failed"; code: string; message: string; status: number };

export function classifyWebSearchHttp(
  provider: WebSearchProvider,
  status: number,
  body: unknown,
): WebSearchHttpOutcome {
  if (status === 429) return { kind: "transport", transport: { kind: "rate_limited" } };
  if (status === 408 || status === 504)
    return { kind: "transport", transport: { kind: "timeout" } };
  if (status >= 200 && status < 300)
    return {
      kind: "transport",
      transport: { kind: "ok", response: parseWebSearchResponse(provider, body) },
    };
  const detail =
    isObject(body) && isObject(body.error) && typeof body.error.message === "string"
      ? `: ${body.error.message.slice(0, 300)}`
      : "";
  return {
    kind: "failed",
    code: WEB_SEARCH_PROVIDER_ERROR,
    status,
    message: `The web search provider answered HTTP ${status}${detail}`,
  };
}

export interface WebSearchStepOutput {
  data: unknown;
  citations: WebSearchCitation[];
  searches: number;
}

export function webSearchStepOutput(settled: SettledWebSearch): WebSearchStepOutput {
  return { data: settled.output, citations: settled.citations, searches: settled.searches };
}

function unescapeDoubleDollar(text: string): string {
  return text.replaceAll("$${", "${");
}

export function webSearchQueryText(
  template: string,
  tokens: ReadonlyArray<{ raw: string; span: { start: number; end: number } }>,
  values: ReadonlyMap<string, unknown>,
): string {
  let out = "";
  let cursor = 0;
  for (const token of tokens) {
    out += unescapeDoubleDollar(template.slice(cursor, token.span.start));
    const value = values.get(token.raw);
    if (!values.has(token.raw)) out += token.raw;
    else out += typeof value === "string" ? value : (JSON.stringify(value) ?? "null");
    cursor = token.span.end;
  }
  out += unescapeDoubleDollar(template.slice(cursor));
  return out.replace(/\s+/g, " ").trim();
}
