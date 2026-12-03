import { setupJobSlug } from "@shared/setup-jobs.ts";
import type { Candidate, TenantReader } from "./attention-readers.ts";
import { MORNING_BRIEF_OFFER_ID } from "./core/attention.ts";
import { readMorningBriefFacts } from "./persistence/morning-brief.ts";

export const MORNING_BRIEF_DELAY_MS = 24 * 60 * 60 * 1000;
export const MORNING_BRIEF_SETUP_HREF = "/cockpit?setup=1&job=morningBrief";

export const readMorningBriefOffer: TenantReader = async (db, tenantId, now) => {
  const facts = await readMorningBriefFacts(
    db,
    tenantId,
    new Date(now.getTime() - MORNING_BRIEF_DELAY_MS),
    setupJobSlug("morningBrief"),
  );
  if (!facts.connected_since || facts.workflow_exists) return [];
  const offer: Candidate = {
    source: "offers",
    item: {
      id: MORNING_BRIEF_OFFER_ID,
      class: "decide",
      severity: "notice",
      kind: "offer",
      subject: { kind: "settings", id: tenantId, name: "Morning brief" },
      reason: "morning_brief_offer",
      trigger: null,
      cause_class: null,
      counts: {},
      since: facts.connected_since.toISOString(),
      deadline: null,
      detail:
        "Get a short summary of today's meetings and unread mail each morning. You review the workflow before it runs.",
      actions: [
        {
          verb: "open",
          href: MORNING_BRIEF_SETUP_HREF,
          primary: true,
          permission: "conversation:write",
        },
      ],
    },
  };
  return [offer];
};
