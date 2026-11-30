import { expect, test } from "bun:test";
import { localEmbeddingAssetResponse } from "../local-runtime.ts";

test("the embedding asset resolver only serves embedded files", async () => {
  const embedded = await localEmbeddingAssetResponse("https://models.example/model_quantized.onnx");
  const remote = await localEmbeddingAssetResponse("https://models.example/not-embedded.onnx");
  expect(embedded.status).toBe(200);
  expect(Number(embedded.headers.get("content-length"))).toBeGreaterThan(0);
  expect(remote.status).toBe(404);
});
