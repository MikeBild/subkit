import { z } from "zod";

export const PreparedRequestProofSchema = z
  .object({
    version: z.literal(1),
    digest: z.string().regex(/^[a-f0-9]{64}$/),
    max_attempts: z.number().int().min(1).max(20),
  })
  .strict();

export const PreparedRequestReviewSchema = z
  .object({
    method: z.string().min(1),
    url: z.string().min(1),
    redacted_request_json: z.string().max(16_000),
    request_review_truncated: z.boolean(),
    opaque_payload_omitted: z.boolean(),
    body_bytes: z.number().int().nonnegative().optional(),
  })
  .strict();
