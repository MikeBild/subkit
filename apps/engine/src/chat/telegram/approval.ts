import { isUuid } from "../../utils/index.ts";
import type { ApprovalCard, ChatInteractionAction } from "../types.ts";

export function telegramApprovalButtons(card: ApprovalCard) {
  if (!isUuid(card.approval_id) || !isUuid(card.conversation_id))
    throw new Error("Approval and conversation identifiers must be UUIDs");
  const packed = Buffer.from((card.approval_id + card.conversation_id).replaceAll("-", ""), "hex");
  const data = packed.toString("base64url");
  return {
    inline_keyboard: [
      [
        { text: "Approve", callback_data: "a" + data },
        { text: "Reject", callback_data: "r" + data },
      ],
    ],
  };
}

function uuidFromBytes(bytes: Buffer): string {
  const hex = bytes.toString("hex");
  return [
    hex.slice(0, 8),
    hex.slice(8, 12),
    hex.slice(12, 16),
    hex.slice(16, 20),
    hex.slice(20),
  ].join("-");
}

export function telegramApprovalAction(data: string): ChatInteractionAction | null {
  if (!/^[ar][\w-]{43}$/.test(data)) return null;
  const packed = Buffer.from(data.slice(1), "base64url");
  if (packed.toString("base64url") !== data.slice(1)) return null;
  const verb = data.startsWith("a") ? "approve" : "reject";
  return {
    action_id: verb + ":" + uuidFromBytes(packed.subarray(0, 16)),
    value: uuidFromBytes(packed.subarray(16)),
  };
}
