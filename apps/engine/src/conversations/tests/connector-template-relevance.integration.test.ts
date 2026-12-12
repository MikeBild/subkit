import { expect, test } from "bun:test";
import { embeddingsAvailable } from "../../embeddings/index.ts";
import { suggestConnectorTemplatesHybrid } from "../connector-template-vector.ts";

test("bug #1343: pinned embeddings reject an unknown vendor and retain payment intent", async () => {
  expect(await embeddingsAvailable()).toBe(true);
  const missing = await suggestConnectorTemplatesHybrid({ query: "Qzxvplmno", limit: 5 });
  const known = await suggestConnectorTemplatesHybrid({ query: "Stripe", limit: 1 });
  const semantic = await suggestConnectorTemplatesHybrid({
    query: "take a payment from a customer",
    limit: 1,
  });
  expect(known.map((r) => r.template.slug)).toEqual(["stripe"]);
  expect(semantic.map((r) => r.template.slug)).toEqual(["stripe"]);
  expect(missing).toEqual([]);
}, 120_000);
