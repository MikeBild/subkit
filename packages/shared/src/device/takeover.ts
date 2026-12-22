import { z } from "zod";

export const TAKEOVER_MAX_FPS = 8;
export const TAKEOVER_FRAME_MAX_BYTES = 400 * 1024;
export const TAKEOVER_TEXT_MAX = 2000;
export const TAKEOVER_INPUTS_PER_SECOND = 60;

const share = z.number().min(0).max(1);
const delta = z.number().min(-5000).max(5000);

export const TAKEOVER_KEYS = [
  "Enter",
  "Tab",
  "Escape",
  "Backspace",
  "Delete",
  "ArrowUp",
  "ArrowDown",
  "ArrowLeft",
  "ArrowRight",
  "Home",
  "End",
  "PageUp",
  "PageDown",
] as const;
export type TakeoverKey = (typeof TAKEOVER_KEYS)[number];

export const TakeoverInputSchema = z.discriminatedUnion("type", [
  z
    .object({
      type: z.literal("pointer"),
      action: z.enum(["move", "down", "up"]),
      x: share,
      y: share,
      button: z.enum(["left", "right", "middle"]),
      clicks: z.number().int().min(1).max(3),
    })
    .strict(),
  z.object({ type: z.literal("wheel"), x: share, y: share, dx: delta, dy: delta }).strict(),
  z.object({ type: z.literal("key"), key: z.enum(TAKEOVER_KEYS), shift: z.boolean() }).strict(),
  z.object({ type: z.literal("text"), text: z.string().min(1).max(TAKEOVER_TEXT_MAX) }).strict(),
  z.object({ type: z.literal("back") }).strict(),
  z.object({ type: z.literal("reload") }).strict(),
]);
export type TakeoverInput = z.infer<typeof TakeoverInputSchema>;

export const TakeoverFrameSchema = z
  .object({
    seq: z.number().int().nonnegative(),
    jpeg: z
      .custom<Uint8Array>((value) => value instanceof Uint8Array)
      .refine((bytes) => bytes.length > 0 && bytes.length <= TAKEOVER_FRAME_MAX_BYTES),
    width: z.number().int().min(1).max(10_000),
    height: z.number().int().min(1).max(10_000),
    url: z.string().max(2000).nullable(),
  })
  .strict();
export type TakeoverFrame = z.infer<typeof TakeoverFrameSchema>;
