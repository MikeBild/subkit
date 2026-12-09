import { principalName, useOptionalSession } from "@/app/session-context";
import { useI18n } from "@/lib/i18n-context";

export function useChatAuthor(): string {
  const session = useOptionalSession();
  const { t } = useI18n();
  const fallback = t("common.member");
  return session ? principalName(session.principal, fallback) : fallback;
}
