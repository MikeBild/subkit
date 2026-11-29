import { createHttpTestServer } from "../../../http/tests/setup.ts";

export async function createAiSettingsTestServer(
  label: string,
  options?: Parameters<typeof createHttpTestServer>[1],
) {
  const context = await createHttpTestServer(label, options);
  return {
    ...context,
    request(method: string, suffix = "", body?: unknown, key = context.apiKey) {
      return fetch(`${context.baseUrl}/v1/settings/ai/connections${suffix}`, {
        method,
        headers: { authorization: `Bearer ${key}`, "content-type": "application/json" },
        ...(body ? { body: JSON.stringify(body) } : {}),
      });
    },
  };
}
