import { useQuery } from "@tanstack/react-query";
import { apiCall } from "@/api/call";
import { absolute, settingsHref } from "@/app/links";
import { useSession } from "@/app/session";
import { Button } from "@/components/cockpit/patterns";
import { useI18n } from "@/lib/i18n-context";

export function TrialNotice({ accessFailed }: { accessFailed: boolean }) {
  const session = useSession();
  const { t, dateTime } = useI18n();
  const hosted = session.tenant.origin === "self_service";
  const trial = useQuery({
    queryKey: ["hosted-trial", session.tenant.id],
    enabled: hosted && !session.ai_access.own_key,
    queryFn: () => apiCall("get", "/v1/identity/trial", {}),
    retry: false,
  });
  const status = hosted && !session.ai_access.own_key ? trial.data : undefined;
  if (status?.eligible && status.expires_at && !accessFailed)
    return (
      <p className="mb-2 text-sm text-muted-foreground" data-testid="chat-trial-remaining">
        {t("welcome.trial.remaining", {
          count: status.messages_remaining,
          total: status.message_limit,
          end: dateTime(status.expires_at),
        })}
      </p>
    );
  if (!accessFailed && (!status?.expires_at || status.state === "not_eligible")) return null;
  const canConfigure = hosted
    ? session.principal.is_owner || session.permissions.includes("identity:write")
    : session.permissions.includes("settings:write:global");
  return (
    <div className="mb-2 grid justify-items-start gap-2 text-sm" role="status">
      <span>{t(canConfigure ? "welcome.trial.connect" : "welcome.trial.ask")}</span>
      {canConfigure && (
        <Button size="sm" variant="outline" asChild>
          <a
            target="_blank"
            rel="noopener noreferrer"
            href={absolute(settingsHref(null, { area: "ai" }))}
          >
            {t("instanceSetup.step.ai")}
          </a>
        </Button>
      )}
    </div>
  );
}
