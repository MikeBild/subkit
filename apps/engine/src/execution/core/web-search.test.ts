import { describe, expect, test } from "bun:test";
import {
  anthropicWebSearchRequest,
  checkWebSearchSchemaAdmission,
  normalizeResultUrl,
  openAiWebSearchRequest,
  parseAnthropicWebSearchResponse,
  parseOpenAiWebSearchResponse,
  settleWebSearch,
  WEB_SEARCH_OUTPUT_INVALID,
  WEB_SEARCH_OUTPUT_SCHEMA_INVALID,
  WEB_SEARCH_RATE_LIMITED,
  WEB_SEARCH_TIMEOUT,
  webSearchEmptyValue,
} from "./web-search.ts";

const listingSchema = {
  type: "array",
  items: {
    type: "object",
    required: ["title", "url"],
    properties: { title: { type: "string" }, url: { type: "string" } },
  },
};

const offerSchema = {
  type: ["object", "null"],
  required: ["offers_zero_percent"],
  properties: { offers_zero_percent: { type: "boolean" } },
};

describe("web_search declared empty value", () => {
  test("is [] for an array schema and null otherwise", () => {
    expect(webSearchEmptyValue(listingSchema)).toEqual([]);
    expect(webSearchEmptyValue(offerSchema)).toBeNull();
    expect(webSearchEmptyValue({ type: "object" })).toBeNull();
  });

  test("admits schemas that accept their empty value", () => {
    expect(checkWebSearchSchemaAdmission(listingSchema)).toEqual({ ok: true, empty: [] });
    expect(checkWebSearchSchemaAdmission(offerSchema)).toEqual({ ok: true, empty: null });
  });

  test("refuses an array schema with minItems 1 and names the empty value", () => {
    const result = checkWebSearchSchemaAdmission({ ...listingSchema, minItems: 1 });
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.code).toBe("web_search_schema_rejects_empty");
    expect(result.message).toContain("[]");
    expect(result.message).toContain("minItems");
  });

  test("refuses an object schema that does not admit null", () => {
    const result = checkWebSearchSchemaAdmission({ type: "object" });
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.code).toBe("web_search_schema_rejects_empty");
    expect(result.message).toContain("null");
  });

  test("refuses a schema that does not compile", () => {
    const result = checkWebSearchSchemaAdmission({ type: "array", minItems: "one" });
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.code).toBe("web_search_schema_invalid");
  });
});

describe("provider responses", () => {
  test("reads OpenAI Responses output text, url citations and search calls", () => {
    const parsed = parseOpenAiWebSearchResponse({
      output: [
        { type: "web_search_call", id: "ws_1", status: "completed" },
        { type: "web_search_call", id: "ws_2", status: "completed" },
        {
          type: "message",
          content: [
            {
              type: "output_text",
              text: '[{"title":"Hymer ML-T 580","url":"https://dealer.example/a"}]',
              annotations: [
                { type: "url_citation", url: "https://dealer.example/a", title: "Dealer A" },
                { type: "file_citation", file_id: "f" },
              ],
            },
          ],
        },
      ],
      usage: { input_tokens: 100, output_tokens: 20 },
    });
    expect(parsed).toEqual({
      text: '[{"title":"Hymer ML-T 580","url":"https://dealer.example/a"}]',
      citations: [{ url: "https://dealer.example/a", title: "Dealer A" }],
      searches: 2,
      tokens: 120,
    });
  });

  test("reads Anthropic text blocks, search result citations and server tool use", () => {
    const parsed = parseAnthropicWebSearchResponse({
      content: [
        { type: "server_tool_use", id: "srvtoolu_1", name: "web_search", input: { query: "q" } },
        { type: "web_search_tool_result", tool_use_id: "srvtoolu_1", content: [] },
        {
          type: "text",
          text: '{"offers_zero_percent":',
          citations: [
            {
              type: "web_search_result_location",
              url: "https://tesla.example/finance",
              title: "Financing",
            },
          ],
        },
        { type: "text", text: " true}" },
      ],
      usage: { input_tokens: 50, output_tokens: 10, server_tool_use: { web_search_requests: 1 } },
    });
    expect(parsed).toEqual({
      text: '{"offers_zero_percent": true}',
      citations: [{ url: "https://tesla.example/finance", title: "Financing" }],
      searches: 1,
      tokens: 60,
    });
  });

  test("treats bodies without the expected shape as empty text", () => {
    expect(parseOpenAiWebSearchResponse("nope")).toEqual({
      text: "",
      citations: [],
      searches: 0,
      tokens: 0,
    });
    expect(parseAnthropicWebSearchResponse({ content: "x" })).toEqual({
      text: "",
      citations: [],
      searches: 0,
      tokens: 0,
    });
  });
});

describe("settling a web search", () => {
  const ok = (text: string, citations = [] as { url: string; title: string | null }[]) => ({
    kind: "ok" as const,
    response: { text, citations, searches: 1, tokens: 10 },
  });

  test("returns schema-valid JSON, including fenced JSON, with citations", () => {
    const settled = settleWebSearch({
      schema: listingSchema,
      maxResults: 10,
      transport: ok('```json\n[{"title":"A","url":"https://a.example/x"}]\n```', [
        { url: "https://a.example/x", title: "A" },
      ]),
    });
    expect(settled).toEqual({
      output: [{ title: "A", url: "https://a.example/x" }],
      citations: [{ url: "https://a.example/x", title: "A" }],
      searches: 1,
      tokens: 10,
      warning: null,
    });
  });

  test("limits array output to max_results", () => {
    const items = Array.from({ length: 5 }, (_, i) => ({ title: `t${i}`, url: `https://x/${i}` }));
    const settled = settleWebSearch({
      schema: listingSchema,
      maxResults: 2,
      transport: ok(JSON.stringify(items)),
    });
    expect(settled.output).toEqual(items.slice(0, 2));
  });

  test("returns the declared empty value with a warning for unparsable text", () => {
    const settled = settleWebSearch({
      schema: listingSchema,
      maxResults: 10,
      transport: ok("I could not find anything."),
    });
    expect(settled.output).toEqual([]);
    expect(settled.warning?.code).toBe(WEB_SEARCH_OUTPUT_INVALID);
    expect(settled.searches).toBe(1);
  });

  test("returns the declared empty value with a warning for schema-invalid JSON", () => {
    const settled = settleWebSearch({
      schema: offerSchema,
      maxResults: 10,
      transport: ok('{"offers_zero_percent":"yes"}'),
    });
    expect(settled.output).toBeNull();
    expect(settled.warning?.code).toBe(WEB_SEARCH_OUTPUT_SCHEMA_INVALID);
  });

  test("returns the declared empty value with a warning on timeout and rate limit", () => {
    const timeout = settleWebSearch({
      schema: listingSchema,
      maxResults: 10,
      transport: { kind: "timeout" },
    });
    expect(timeout).toMatchObject({ output: [], citations: [], searches: 0, tokens: 0 });
    expect(timeout.warning?.code).toBe(WEB_SEARCH_TIMEOUT);
    const limited = settleWebSearch({
      schema: offerSchema,
      maxResults: 10,
      transport: { kind: "rate_limited", retryAfterSeconds: 30 },
    });
    expect(limited.output).toBeNull();
    expect(limited.warning?.code).toBe(WEB_SEARCH_RATE_LIMITED);
    expect(limited.warning?.message).toContain("next scheduled run");
  });

  test("deduplicates citations on the normalized URL", () => {
    const settled = settleWebSearch({
      schema: listingSchema,
      maxResults: 10,
      transport: ok("[]", [
        { url: "https://Dealer.example/a/?utm_source=x#top", title: "A" },
        { url: "https://dealer.example/a", title: "A again" },
      ]),
    });
    expect(settled.citations).toEqual([
      { url: "https://Dealer.example/a/?utm_source=x#top", title: "A" },
    ]);
  });
});

describe("normalizeResultUrl", () => {
  test("lowercases the host, drops fragments, tracking parameters and trailing slashes", () => {
    expect(normalizeResultUrl("HTTPS://Dealer.Example:443/Listing/42/?utm_medium=a&id=7#x")).toBe(
      "https://dealer.example/Listing/42?id=7",
    );
    expect(normalizeResultUrl("https://dealer.example/")).toBe("https://dealer.example/");
  });

  test("keeps text that is not a URL, trimmed", () => {
    expect(normalizeResultUrl("  listing-42 ")).toBe("listing-42");
  });
});

describe("provider requests", () => {
  const input = {
    model: "m",
    query: "Tesla Germany 0% financing Model Y",
    instructions: "Decide whether the offer exists.",
    schema: offerSchema,
    maxResults: 5,
    allowedDomains: ["tesla.com"],
    maxOutputTokens: 1024,
  };

  test("OpenAI uses the Responses API with the web_search tool and domain filter", () => {
    const request = openAiWebSearchRequest(input);
    expect(request.method).toBe("POST");
    expect(request.path).toBe("/responses");
    expect(request.body.tools).toEqual([
      { type: "web_search", filters: { allowed_domains: ["tesla.com"] } },
    ]);
    expect(request.body.input).toBe(input.query);
    expect(String(request.body.instructions)).toContain("Decide whether the offer exists.");
    expect(String(request.body.instructions)).toContain("answer null");
  });

  test("Anthropic uses Messages with the server web search tool", () => {
    const request = anthropicWebSearchRequest({
      ...input,
      schema: listingSchema,
      allowedDomains: [],
    });
    expect(request.path).toBe("/messages");
    expect(request.body.tools).toEqual([
      { type: "web_search_20250305", name: "web_search", max_uses: 5 },
    ]);
    expect(request.body.messages).toEqual([{ role: "user", content: input.query }]);
    expect(request.body.max_tokens).toBe(1024);
    expect(String(request.body.system)).toContain("answer []");
  });
});
