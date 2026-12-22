import { z } from "zod";
import { TAKEOVER_FRAME_MAX_BYTES } from "./takeover.ts";

export const TAKEOVER_SEALED_FRAME_MAX_BYTES = TAKEOVER_FRAME_MAX_BYTES + 8 * 1024;
export const TAKEOVER_SEALED_INPUT_MAX_BYTES = 64 * 1024;

export const TakeoverPublicKeySchema = z.string().regex(/^[A-Za-z0-9_-]{87}$/u);
export const TakeoverViewerIdSchema = z.string().uuid();

export const TakeoverJoinSchema = z.object({ public_key: TakeoverPublicKeySchema }).strict();
export const TakeoverJoinedSchema = z
  .object({ command_id: z.string(), viewer_id: TakeoverViewerIdSchema })
  .strict();
export const TakeoverAcceptSchema = z
  .object({ viewer_id: TakeoverViewerIdSchema, public_key: TakeoverPublicKeySchema })
  .strict();
