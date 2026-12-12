import { expect, test } from "bun:test";
import { withSelfHostedDriverFetchForTests } from "../../test-helpers/driver-fetch.ts";
import { discoverConnectorEndpoints } from "./index.ts";

for (const provider of [
  {
    slug: "openai",
    base: "https://api.openai.com/v1",
    path: "/responses",
    field: "input",
    output: "output",
  },
  {
    slug: "anthropic",
    base: "https://api.anthropic.com/v1",
    path: "/messages",
    field: "messages",
    output: "content",
  },
]) {
  for (const input of [{ template_id: provider.slug }, { base_url: provider.base }]) {
    test(`AC-2: ${provider.slug} recorded contract is available without docs via ${Object.keys(input)[0]}`, async () => {
      let calls = 0;
      await withSelfHostedDriverFetchForTests(
        (async (_input: RequestInfo | URL, _init?: RequestInit) => {
          calls++;
          return new Response("Unavailable", { status: 421 });
        }) as typeof fetch,
        async () => {
          const result = await discoverConnectorEndpoints(input);
          expect(result.strategy).toBe("template-documented");
          const endpoint = result.endpoints.find(
            (e) => e.path === provider.path && e.method === "POST",
          );
          expect(endpoint).toBeDefined();
          const schema = endpoint?.request_body_schema as { type: string; required: string[] };
          expect(schema.type).toBe("object");
          expect(schema.required).toContain("model");
          expect(schema.required).toContain(provider.field);
          expect(endpoint?.request_content_type).toBe("application/json");
          expect(endpoint?.response_schemas["200"]).toMatchObject({
            type: "object",
            properties: { [provider.output]: { type: "array" } },
          });
          expect(endpoint?.description).toContain("text");
          expect(calls).toBe(0);
        },
      );
    });
  }
}
