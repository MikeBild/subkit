export * from "./approval.ts";
export {
  type ApprovalAction,
  type ApprovalActionTarget,
  isExternalRequestTool,
} from "./approval-action.ts";
export * from "./approval-portal.ts";
export type { ApprovalSubject } from "./approval-subject.ts";
export * from "./dispatcher.ts";
export { isEgressAdministrator } from "./persistence/approval-egress.ts";
export * from "./policy.ts";
export { conversationToolProvider } from "./providers/conversation.ts";
export { staticToolProvider } from "./providers/static.ts";
export * from "./registry.ts";
export * from "./types.ts";

import { conversationToolProvider } from "./providers/conversation.ts";
import { staticToolProvider } from "./providers/static.ts";
import { buildRegistry, type ToolRegistry } from "./registry.ts";

let UNIFIED_REGISTRY: ToolRegistry | null = null;
export function getUnifiedRegistry(): ToolRegistry {
  if (!UNIFIED_REGISTRY) {
    UNIFIED_REGISTRY = buildRegistry([staticToolProvider, conversationToolProvider]);
  }
  return UNIFIED_REGISTRY;
}
