import { Button } from "@ui/atoms/button";
import { IconButton } from "@ui/molecules/icon-button";
import { Send, X } from "lucide-react";
import { absolute } from "@/app/links";
import { useI18n } from "@/lib/i18n-context";
import { CHAT_INDENT } from "./rhythm";

export function TelegramOffer({ onClose }: { onClose: () => void }) {
  const { t } = useI18n();
  return (
    <aside
      aria-label={t("chat.telegramOffer.label")}
      className={`mt-2 flex items-center gap-2 rounded-md border px-3 py-2 text-sm ${CHAT_INDENT}`}
      data-testid="chat-telegram-offer"
    >
      <Send className="size-4 shrink-0 text-muted-foreground" aria-hidden />
      <p className="min-w-0 flex-1">{t("chat.telegramOffer.text")}</p>
      <Button asChild size="sm" variant="outline">
        <a
          href={absolute("/settings/telegram")}
          onClick={onClose}
          data-testid="chat-telegram-offer-open"
        >
          {t("chat.telegramOffer.open")}
        </a>
      </Button>
      <IconButton
        label={t("chat.telegramOffer.dismiss")}
        onClick={onClose}
        data-testid="chat-telegram-offer-dismiss"
      >
        <X />
      </IconButton>
    </aside>
  );
}
