import { Skeleton } from "@ui/atoms/skeleton";
import {
  Button,
  ConfirmDialog,
  DataState,
  Section,
  useConfirmTarget,
} from "@/components/cockpit/patterns";
import { formatDateTime } from "@/lib/i18n";
import { useI18n } from "@/lib/i18n-context";
import { type PersonConversationRow, personConversationRow } from "./model/person-conversations";
import { useDeletePersonConversation, usePersonConversations } from "./use-person-conversations";

const LIST = "grid gap-1";
const ROW = "flex min-w-0 items-center gap-2 rounded-md px-2 py-1 text-sm";

export function PersonConversationsSkeleton({ rows = 3 }: { rows?: number }) {
  return (
    <ul aria-hidden className={LIST} data-slot="person-conversations-skeleton">
      {Array.from({ length: rows }, (_, index) => (
        <li key={index} className={ROW}>
          <span className="flex min-w-0 flex-1 flex-col gap-1">
            <Skeleton className={index % 2 ? "h-4 w-1/3" : "h-4 w-1/2"} />
            <Skeleton className="h-3 w-32" />
          </span>
          <Skeleton className="h-10 w-16 rounded-control" />
        </li>
      ))}
    </ul>
  );
}

export function PersonConversations({ personId, name }: { personId: string; name: string }) {
  const { t, locale } = useI18n();
  const confirmation = useConfirmTarget<PersonConversationRow>();
  const list = usePersonConversations(personId);
  const remove = useDeletePersonConversation(() => confirmation.close());
  const labels = {
    hidden: t("chat.visibility.hiddenTitle"),
    untitled: t("chat.untitled"),
  };
  const rows = (list.data?.items ?? []).map((item) => personConversationRow(item, labels));
  const target = confirmation.target;
  return (
    <Section label={t("people.conversations")} testId="people-sheet-conversations">
      <p className="text-xs text-muted-foreground">{t("people.conversations.help")}</p>
      {list.isError ? (
        <DataState
          state="error"
          line={t("people.conversations.loadFailed")}
          onRetry={() => list.refetch()}
          testId="people-conversations-failed"
        />
      ) : list.isPending ? (
        <DataState
          state="loading"
          line={t("platform.inProgress")}
          testId="people-conversations-loading"
          skeleton={<PersonConversationsSkeleton />}
        />
      ) : rows.length === 0 ? (
        <p className="text-sm text-muted-foreground" data-testid="people-conversations-empty">
          {t("people.conversations.empty")}
        </p>
      ) : (
        <ul className={LIST} data-testid="people-conversations">
          {rows.map((row, index) => (
            <li key={row.id} className={ROW} data-testid={`people-conversation-${index}`}>
              <span className="grid min-w-0 flex-1">
                <span className={row.hidden ? "truncate italic" : "truncate"}>{row.title}</span>
                <span className="text-xs text-muted-foreground">
                  {t("people.conversations.updated", {
                    date: formatDateTime(locale, row.updated_at),
                  })}
                </span>
              </span>
              <Button
                variant="ghost"
                size="sm"
                onClick={() => confirmation.ask(row)}
                aria-label={t("people.conversations.deleteLabel", { title: row.title })}
                data-testid={`people-conversation-delete-${index}`}
              >
                {t("chat.delete")}
              </Button>
            </li>
          ))}
        </ul>
      )}
      <ConfirmDialog
        {...confirmation.dialog({ locked: remove.isPending })}
        object={t("people.conversations.object", { name })}
        verb={t("chat.delete.verb")}
        consequence={
          target?.hidden
            ? t("people.conversations.consequenceHidden", {
                date: formatDateTime(locale, target.updated_at),
              })
            : t("chat.delete.consequence", { title: target?.title ?? "" })
        }
        destructive
        pending={remove.isPending}
        onConfirm={async () => {
          if (target) await remove.mutateAsync(target).catch(() => {});
        }}
        testId="people-conversation-delete-confirm"
      />
    </Section>
  );
}
