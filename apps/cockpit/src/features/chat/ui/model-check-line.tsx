import type { AiSelectionCheck } from "@/api/ai-setup";
import { absolute, settingsHref } from "@/app/links";
import { useSession } from "@/app/session";
import { Button } from "@/components/cockpit/patterns";
import { ModelCheckNotice, modelCheckFailureOf, useAiSelectionCheck } from "@/features/settings";
import { useI18n } from "@/lib/i18n-context";

export function ModelCheckLineView({ check }: { check: AiSelectionCheck | undefined }) {
  const { t } = useI18n();
  if (!check?.model) return null;
  if (check.status === "pending")
    return (
      <p
        role="status"
        className="mb-2 text-sm text-muted-foreground"
        data-testid="chat-model-check-pending"
      >
        {t("modelCheck.chat.pending", { model: check.model })}
      </p>
    );
  const failure = check.status === "failed" ? modelCheckFailureOf(check) : null;
  if (!failure) return null;
  return (
    <div className="mb-2 grid justify-items-start gap-2" data-testid="chat-model-check">
      <p className="text-sm font-medium">{t("modelCheck.chat.failed", { model: check.model })}</p>
      <ModelCheckNotice failure={failure} testId="chat-model-check-notice" />
      <Button size="sm" variant="outline" asChild>
        <a
          data-testid="chat-model-check-open"
          target="_blank"
          rel="noopener noreferrer"
          href={absolute(settingsHref(null, { area: "ai" }))}
        >
          {t("modelCheck.chat.open")}
        </a>
      </Button>
    </div>
  );
}

export function ModelCheckLine() {
  const session = useSession();
  const allowed = session.permissions.includes("settings:read");
  const check = useAiSelectionCheck(allowed);
  return allowed ? <ModelCheckLineView check={check.data} /> : null;
}
