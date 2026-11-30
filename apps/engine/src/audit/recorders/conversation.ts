import { auditAwait } from "../audit.ts";
import { AuditAction } from "../types.ts";
import { type RecordedEntry, type RecorderBase, resolveActor } from "./types.ts";

export interface RecordConversationSkillLoadedParams extends RecorderBase {
  conversation_id: string;
  skill_id: string;
  skill_slug: string;
  skill_title: string;
  skill_version?: number;
  already_loaded: boolean;
}

export async function recordConversationSkillLoaded(
  p: RecordConversationSkillLoadedParams,
): Promise<RecordedEntry> {
  return auditAwait(
    {
      tenant_id: p.tenant_id,
      ...resolveActor(p),
      action: AuditAction.CONVERSATION_SKILL_LOADED,
      resource_type: "conversation",
      resource_id: p.conversation_id,
      result: "success",
      reason: p.already_loaded ? "skill_re_promoted" : "skill_loaded",
      metadata: {
        skill_id: p.skill_id,
        skill_slug: p.skill_slug,
        skill_title: p.skill_title,
        ...(p.skill_version !== undefined
          ? { skill_version: p.skill_version, selection_reason: "load_skill" }
          : {}),
        already_loaded: p.already_loaded,
      },
    },
    p.executor,
  );
}
