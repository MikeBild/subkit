import { useCallback, useEffect, useState } from "react";
import { useSession } from "@/app/session";
import { useTelegramChannelStatus } from "@/features/settings";
import type { SourceTask } from "../model/source-tasks";
import { TELEGRAM_OFFER_DONE, telegramOfferTask } from "../model/telegram-offer";

function read(key: string): string | null {
  try {
    return window.localStorage.getItem(key);
  } catch {
    return TELEGRAM_OFFER_DONE;
  }
}

function write(key: string, value: string) {
  try {
    window.localStorage.setItem(key, value);
  } catch {
    return;
  }
}

export function useTelegramOffer(tasks: readonly SourceTask[]) {
  const { tenant, principal, permissions } = useSession();
  const key = `sk-telegram-offer:${tenant.id}:${principal.id}`;
  const [stored, setStored] = useState(() => read(key));
  const offered = permissions.includes("chat_workspace:write")
    ? telegramOfferTask(tasks, stored)
    : null;
  const status = useTelegramChannelStatus(tenant.id, offered !== null);
  const open = offered !== null && status.data?.items.length === 0;
  const taskId = open ? offered.id : null;
  useEffect(() => {
    if (taskId) write(key, taskId);
  }, [key, taskId]);
  const close = useCallback(() => {
    write(key, TELEGRAM_OFFER_DONE);
    setStored(TELEGRAM_OFFER_DONE);
  }, [key]);
  return { messageId: open ? offered.messageId : null, close };
}
