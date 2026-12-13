import type { ResolvedPrincipal } from "../../auth/index.ts";
import { openSetupSampleFinalRun } from "../../conversations/public/setup-sample.ts";
import type { Db } from "../../db/index.ts";

export function openConversationSetupSampleFinalRun(p: {
  db: Db;
  principal: ResolvedPrincipal;
  request: Request;
  conversation_id: string;
  locale: "de" | "en";
}) {
  return openSetupSampleFinalRun(p);
}
