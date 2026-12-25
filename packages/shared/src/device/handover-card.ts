import { z } from "zod";
import { HANDOVER_REASON_MAX } from "./browser.ts";

export const HANDOVER_CARD_KIND = "device_handover";

export const HANDOVER_CHOICES = ["handed_back", "continue_without", "stopped"] as const;
export type HandoverChoice = (typeof HANDOVER_CHOICES)[number];

export type HandoverOutcome = HandoverChoice | "answered";

export const HandoverCardSchema = z
  .object({
    device_id: z.string().min(1),
    capability: z.enum(["browser", "computer"]),
    reason: z.string().min(1).max(HANDOVER_REASON_MAX),
    website: z.string().max(2048).nullable(),
  })
  .strict();
export type HandoverCard = z.infer<typeof HandoverCardSchema>;

export const HANDOVER_PROMPT = {
  handover: HandoverCardSchema.optional().describe(
    "The step that waits for the person (kind device_handover).",
  ),
};

const CarrierSchema = z.looseObject({
  kind: z.literal(HANDOVER_CARD_KIND),
  handover: HandoverCardSchema,
});

export function handoverCardOf(value: unknown): HandoverCard | null {
  const parsed = CarrierSchema.safeParse(value);
  return parsed.success ? parsed.data.handover : null;
}

export function handoverChoiceOf(output: unknown): HandoverChoice | null {
  const value =
    output !== null && typeof output === "object" ? (output as { value?: unknown }).value : null;
  return HANDOVER_CHOICES.find((choice) => choice === value) ?? null;
}
