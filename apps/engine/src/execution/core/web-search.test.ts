import { describe, expect, test } from "bun:test";
import {
  anthropicWebSearchRequest,
  classifyWebSearchHttp,
  normalizeResultUrl,
  openAiWebSearchRequest,
  parseAnthropicWebSearchResponse,
  parseOpenAiWebSearchResponse,
  parseWebSearchResponse,
  settleWebSearch,
  WEB_SEARCH_CAPABILITY_MISSING,
  WEB_SEARCH_CONNECTION_MISSING,
  WEB_SEARCH_OUTPUT_INVALID,
  WEB_SEARCH_OUTPUT_SCHEMA_INVALID,
  WEB_SEARCH_PROVIDER_ERROR,
  WEB_SEARCH_RATE_LIMITED,
  WEB_SEARCH_TIMEOUT,
  webSearchConnectionGap,
  webSearchProviderFor,
  webSearchQueryText,
  webSearchRequest,
  webSearchStepOutput,
  webSearchUsage,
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

  test("bug #1701: a schema-valid object answer is returned whole, max_results does not cut it", () => {
    const settled = settleWebSearch({
      schema: offerSchema,
      maxResults: 0,
      transport: ok('{"offers_zero_percent":true}'),
    });
    expect(settled.output).toEqual({ offers_zero_percent: true });
    expect(settled.warning).toBeNull();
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

describe("bug #1701: provider choice and connection gaps", () => {
  test("only OpenAI and Anthropic connections can search the web", () => {
    expect(webSearchProviderFor("openai")).toBe("openai");
    expect(webSearchProviderFor("anthropic")).toBe("anthropic");
    expect(webSearchProviderFor("ollama")).toBeNull();
    expect(webSearchProviderFor("")).toBeNull();
  });

  test("a connection that does not exist is named as missing", () => {
    const gap = webSearchConnectionGap("search-ai", null);
    expect(gap?.code).toBe(WEB_SEARCH_CONNECTION_MISSING);
    expect(gap?.message).toContain('"search-ai", which does not exist in this workspace');
    expect(gap?.message).toContain("Settings › AI");
  });

  test("a connection of a kind that cannot search is named with its kind", () => {
    const gap = webSearchConnectionGap("Local", { name: "Local", kind: "ollama" });
    expect(gap?.code).toBe(WEB_SEARCH_CAPABILITY_MISSING);
    expect(gap?.message).toContain('"Local" (ollama) cannot search the web');
  });

  test("a capable connection has no gap", () => {
    expect(webSearchConnectionGap("GPT", { name: "GPT", kind: "openai" })).toBeNull();
    expect(webSearchConnectionGap("Claude", { name: "Claude", kind: "anthropic" })).toBeNull();
  });
});

describe("bug #1701: requests and responses by provider", () => {
  const input = {
    model: "m",
    query: "camper vans",
    instructions: "List offers.",
    schema: listingSchema,
    maxResults: 3,
    allowedDomains: [] as string[],
    maxOutputTokens: 512,
  };

  test("each provider gets its own request shape", () => {
    expect(webSearchRequest("openai", input)).toEqual(openAiWebSearchRequest(input));
    expect(webSearchRequest("openai", input).path).toBe("/responses");
    expect(webSearchRequest("anthropic", input)).toEqual(anthropicWebSearchRequest(input));
    expect(webSearchRequest("anthropic", input).path).toBe("/messages");
  });

  test("Anthropic caps the number of searches between 1 and 10", () => {
    const maxUses = (maxResults: number) =>
      (anthropicWebSearchRequest({ ...input, maxResults }).body.tools as { max_uses: number }[])[0]
        ?.max_uses;
    expect(maxUses(0)).toBe(1);
    expect(maxUses(50)).toBe(10);
  });

  test("each provider's body is read with its own parser", () => {
    const openAi = {
      output: [{ type: "message", content: [{ type: "output_text", text: "[]" }] }],
    };
    const anthropic = { content: [{ type: "text", text: "null" }] };
    expect(parseWebSearchResponse("openai", openAi).text).toBe("[]");
    expect(parseWebSearchResponse("openai", anthropic).text).toBe("");
    expect(parseWebSearchResponse("anthropic", anthropic).text).toBe("null");
    expect(parseWebSearchResponse("anthropic", openAi).text).toBe("");
  });

  test("usage counts only positive, finite token numbers", () => {
    expect(webSearchUsage({ usage: { input_tokens: 12, output_tokens: 3 } })).toEqual({
      input_tokens: 12,
      output_tokens: 3,
    });
    expect(webSearchUsage({ usage: { input_tokens: -1, output_tokens: "3" } })).toEqual({
      input_tokens: 0,
      output_tokens: 0,
    });
    expect(webSearchUsage(null)).toEqual({ input_tokens: 0, output_tokens: 0 });
    expect(webSearchUsage({ usage: [] })).toEqual({ input_tokens: 0, output_tokens: 0 });
  });
});

describe("bug #1701: classifying the provider's HTTP answer", () => {
  test("429 is a rate limit, 408 and 504 are timeouts", () => {
    expect(classifyWebSearchHttp("openai", 429, {})).toEqual({
      kind: "transport",
      transport: { kind: "rate_limited" },
    });
    for (const status of [408, 504])
      expect(classifyWebSearchHttp("anthropic", status, {})).toEqual({
        kind: "transport",
        transport: { kind: "timeout" },
      });
  });

  test("a 2xx answer is parsed for the provider", () => {
    const outcome = classifyWebSearchHttp("anthropic", 200, {
      content: [{ type: "text", text: "[]" }],
      usage: { input_tokens: 4, output_tokens: 1 },
    });
    expect(outcome).toEqual({
      kind: "transport",
      transport: {
        kind: "ok",
        response: { text: "[]", citations: [], searches: 0, tokens: 5 },
      },
    });
  });

  test("any other status fails with the provider's message, cut to 300 characters", () => {
    expect(classifyWebSearchHttp("openai", 401, { error: { message: "bad key" } })).toEqual({
      kind: "failed",
      code: WEB_SEARCH_PROVIDER_ERROR,
      status: 401,
      message: "The web search provider answered HTTP 401: bad key",
    });
    const long = classifyWebSearchHttp("openai", 500, { error: { message: "x".repeat(400) } });
    expect(long).toMatchObject({
      kind: "failed",
      message: `The web search provider answered HTTP 500: ${"x".repeat(300)}`,
    });
    expect(classifyWebSearchHttp("openai", 502, "Bad Gateway")).toMatchObject({
      kind: "failed",
      message: "The web search provider answered HTTP 502",
    });
    expect(classifyWebSearchHttp("openai", 400, { error: { message: 7 } })).toMatchObject({
      message: "The web search provider answered HTTP 400",
    });
  });
});

describe("bug #1701: step output and query text", () => {
  test("the step output carries the data, the citations and the search count", () => {
    expect(
      webSearchStepOutput({
        output: [{ title: "A", url: "https://a.example" }],
        citations: [{ url: "https://a.example", title: "A" }],
        searches: 2,
        tokens: 99,
        warning: null,
      }),
    ).toEqual({
      data: [{ title: "A", url: "https://a.example" }],
      citations: [{ url: "https://a.example", title: "A" }],
      searches: 2,
    });
  });

  const tokenAt = (template: string, raw: string) => {
    const start = template.indexOf(raw);
    return { raw, span: { start, end: start + raw.length } };
  };

  test("placeholders are filled in as plain text and whitespace is collapsed", () => {
    const template = "Offers for  ${input.model}\n in ${input.region} max ${input.limit}";
    const tokens = ["${input.model}", "${input.region}", "${input.limit}"].map((raw) =>
      tokenAt(template, raw),
    );
    const values = new Map<string, unknown>([
      ["${input.model}", "Model Y"],
      ["${input.region}", { country: "DE" }],
      ["${input.limit}", 5],
    ]);
    expect(webSearchQueryText(template, tokens, values)).toBe(
      'Offers for Model Y in {"country":"DE"} max 5',
    );
  });

  test("an unknown token stays as written, undefined becomes null, $${ stays literal", () => {
    const template = " cost $${price} for ${input.a} and ${input.b} ";
    const tokens = [tokenAt(template, "${input.a}"), tokenAt(template, "${input.b}")];
    const values = new Map<string, unknown>([["${input.b}", undefined]]);
    expect(webSearchQueryText(template, tokens, values)).toBe(
      "cost ${price} for ${input.a} and null",
    );
    expect(webSearchQueryText("plain   query", [], new Map())).toBe("plain query");
  });
});
