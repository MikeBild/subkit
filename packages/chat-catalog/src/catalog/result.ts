import { z } from "zod";
import { JsonSchema } from "../protocol/schema.ts";

const SAFE_DATA_URL =
  /^data:(image\/(png|jpeg|gif|webp|avif)|audio\/[a-z0-9.+-]+|video\/[a-z0-9.+-]+|application\/pdf);base64,[A-Za-z0-9+/=]+$/;

export function isSafeResultUrl(url: string): boolean {
  if (url.startsWith("https://") || url.startsWith("blob:")) return true;
  if (url.startsWith("/") && !url.startsWith("//") && !url.includes("\\")) return true;
  return SAFE_DATA_URL.test(url);
}

export const ResultUrlSchema = z
  .string()
  .max(8_000_000)
  .refine(isSafeResultUrl, "only https, blob, same-origin paths or media data URLs")
  .meta({
    description: "https, blob: or a same-origin path. Never javascript: or HTML data URLs.",
  });

export const ResultFileSchema = z.strictObject({
  url: ResultUrlSchema,
  name: z.string().min(1).max(200),
  mime: z.string().max(120).optional(),
  size: z.number().int().nonnegative().optional(),
});
export type ResultFile = z.infer<typeof ResultFileSchema>;

export const ResultSheetSchema = z.strictObject({
  name: z.string().min(1).max(100),
  rows: z.array(z.record(z.string(), JsonSchema)),
  truncated: z.boolean().optional(),
});
export type ResultSheet = z.infer<typeof ResultSheetSchema>;

export const ResultPayloadSchema = z
  .strictObject({
    mime: z
      .string()
      .max(120)
      .optional()
      .meta({ description: "Declared content type; wins over sniffing." }),
    name: z.string().max(200).optional(),
    data: JsonSchema.optional().meta({
      description: "Inline JSON value, or text for CSV, XML, HTML, Markdown and plain text.",
    }),
    sheets: z
      .array(ResultSheetSchema)
      .max(32)
      .optional()
      .meta({ description: "XLS and XLSX parsed by the engine, one entry per sheet." }),
    file: ResultFileSchema.optional().meta({
      description: "Reference for binary output (PDF, images, audio, video, other files).",
    }),
    currency: z
      .string()
      .regex(/^[A-Z]{3}$/)
      .optional(),
    truncated: z.boolean().optional(),
  })
  .meta({ description: "A workflow or agent result with its content type." });
export type ResultPayload = z.infer<typeof ResultPayloadSchema>;
