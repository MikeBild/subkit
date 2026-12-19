import { useI18n } from "@/lib/i18n-context";

export function SignInServiceConfirm({ issuer }: { issuer: string }) {
  const { t } = useI18n();
  return (
    <div className="grid gap-2" data-testid="connector-sign-in-service">
      <p className="text-sm font-medium">{t("connectorSignInService.title")}</p>
      <p className="break-all rounded-md border bg-muted/40 px-3 py-2 font-mono text-sm">
        {issuer}
      </p>
      <p className="text-sm text-muted-foreground">{t("connectorSignInService.body")}</p>
    </div>
  );
}
