import { useState } from "react";
import { Button, ChatCard, CopyField } from "@/components/cockpit/patterns";
import { useI18n } from "@/lib/i18n-context";
import { maskedSecret, type SecretOnce } from "../model/secret-once";

export function SecretOnceView({
  secret,
  hidden,
  onHide,
}: {
  secret: SecretOnce;
  hidden: boolean;
  onHide(): void;
}) {
  const { t } = useI18n();
  return (
    <ChatCard
      title={t("chat.secretOnce.title", { label: secret.label })}
      line={hidden ? t("chat.secretOnce.hidden") : t("chat.secretOnce.once")}
      testId={`chat-secret-once-${secret.id}`}
      action={
        hidden ? null : (
          <Button variant="outline" size="sm" onClick={onHide} data-testid="chat-secret-once-hide">
            {t("chat.secretOnce.done")}
          </Button>
        )
      }
    >
      {hidden ? (
        <p className="font-mono text-xs text-muted-foreground">{maskedSecret(secret.value)}</p>
      ) : (
        <CopyField value={secret.value} label={secret.label} testId="chat-secret-once-value" />
      )}
    </ChatCard>
  );
}

export function SecretOnceCard({ secret }: { secret: SecretOnce }) {
  const [hidden, setHidden] = useState(false);
  return <SecretOnceView secret={secret} hidden={hidden} onHide={() => setHidden(true)} />;
}
