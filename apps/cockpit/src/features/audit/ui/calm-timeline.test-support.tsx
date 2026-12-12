import { UiProvider } from "@ui/lib/ui-context";
import { createRoot } from "react-dom/client";
import type { Bootstrap } from "@/api/client";
import { SessionContext } from "@/app/session-context";
import { StoryHarness } from "@/app/story-harness";
import type { Locale } from "@/lib/i18n";
import { listQueryKey } from "@/lib/use-infinite-list";
import { ENTRY } from "../model/audit-samples";
import { AuditTimelinePage } from "./audit-timeline";

export function timelineEntry(params: URLSearchParams) {
  return {
    ...ENTRY,
    kind: params.get("kind") === "error" ? ("error" as const) : ("change" as const),
    changes: params.has("populated")
      ? [{ field: "workflow_approvals", before: "pair", after: "single" }]
      : [],
    changed_fields: params.has("populated") ? ["workflow_approvals"] : [],
    trace_id: "trace-private-fixture",
    execution_id: params.has("long")
      ? "execution-private-" + "0123456789abcdef".repeat(10)
      : "execution-private-fixture",
    reason:
      params.get("kind") === "error"
        ? (params.get("reason") ?? "raw_engine_failure_42")
        : "Updated handling",
  };
}
export function mountTimeline() {
  const params = new URLSearchParams(location.search);
  const locale = params.get("locale") === "de" ? "de" : "en";
  const permissions = params.has("forbidden") ? [] : ["audit:read"];
  const entry = timelineEntry(params);
  createRoot(document.getElementById("root")!).render(
    <UiProvider lang={locale}>
      <SessionContext.Provider value={bootstrapFor(locale, permissions)}>
        <StoryHarness
          locale={locale}
          seed={params.has("delayed") ? [] : [[["audit-entry", entry.id], entry]]}
          prefixSeed={
            params.has("delayed")
              ? []
              : [
                  [
                    listQueryKey("/v1/audit-log", {}).slice(0, 3),
                    {
                      pages: [{ items: [entry], next_cursor: null }],
                      pageParams: [null],
                    },
                  ],
                ]
          }
        >
          {() => <AuditTimelinePage />}
        </StoryHarness>
      </SessionContext.Provider>
    </UiProvider>,
  );
}

function bootstrapFor(locale: Locale, permissions: readonly string[]): Bootstrap {
  return {
    principal: {
      id: "22222222-2222-4222-8222-222222222222",
      kind: "user",
      email: "mira@example.com",
      display_name: "Mira",
      role_name: "owner",
      is_owner: true,
      provider: "browser_session",
    },
    tenant: {
      id: "11111111-1111-4111-8111-111111111111",
      slug: "acme",
      display_name: "Acme",
      timezone: "Europe/Berlin",
      language: locale,
      origin: "self_hosted",
      engine_operator: false,
    },
    session: { expires_at: "2026-12-23T10:00:00.000Z", absolute_expires_at: null },
    start_steps: {
      hidden: true,
      connector: true,
      workflow: true,
      run: true,
      people: true,
      client: true,
    },
    ai_access: { configured: true, provider: "anthropic", model: null, own_key: false },
    identity_memberships: false,
    local_sign_in: true,
    permissions: [...permissions],
    csrf_token: "csrf",
    version: "12.1.5",
    oauth_callback_url: null,
    recent_conversations: [],
  };
}
