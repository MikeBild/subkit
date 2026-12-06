import { Skel } from "@ui/atoms/skeleton";
import type { InfiniteRows } from "@ui/lib/table";
import { IconButton } from "@ui/molecules/icon-button";
import { GroupedList, GroupedListItem } from "@ui/organisms/grouped-list";
import { Plus, Users } from "lucide-react";
import type { Conversation } from "@/api/client";
import { ActionMenu, DataState } from "@/components/cockpit/patterns";
import { formatShortRelativeTime, type TranslationKey } from "@/lib/i18n";
import { useI18n } from "@/lib/i18n-context";
import { conversationExcerpt } from "@/lib/presentation";
import {
  activityAt,
  type ConversationGroupId,
  groupConversations,
} from "../model/conversation-groups";
import { actionLabel } from "../model/labels";
import { type ConversationRowLabels, conversationRow } from "../model/list-model";
import { isContentHidden } from "../model/visibility";

const GROUP_LABEL = {
  pinned: "chat.group.pinned",
  waiting: "chat.group.waiting",
  today: "chat.group.today",
  yesterday: "chat.group.yesterday",
  week: "chat.group.week",
  older: "chat.group.older",
} as const satisfies Record<ConversationGroupId, TranslationKey>;

export interface ConversationListProps {
  conversations: readonly Conversation[];
  activeId: string | null;
  onSelect(id: string): void;
  onNew(): void;
  search: string;
  onSearch(value: string): void;
  pinned: ReadonlySet<string>;
  onTogglePin(id: string): void;
  onToggleHide?: ((conversation: Conversation) => void) | undefined;
  showHidden: boolean;
  hiddenCount: number;
  onToggleHidden(): void;
  labelsFor?: ((conversation: Conversation) => ConversationRowLabels) | undefined;
  failed?: { title: string; onRetry(): void } | null;
  infinite?: InfiniteRows | undefined;
  loading?: boolean;
  now?: Date;
}

export function ConversationList({
  conversations,
  activeId,
  onSelect,
  onNew,
  search,
  onSearch,
  pinned,
  onTogglePin,
  onToggleHide,
  showHidden,
  hiddenCount,
  onToggleHidden,
  labelsFor,
  failed,
  infinite,
  loading = false,
  now = new Date(),
}: ConversationListProps) {
  const { t, locale } = useI18n();
  const labels =
    labelsFor ??
    ((conversation: Conversation) => ({
      untitled: t(isContentHidden(conversation) ? "chat.visibility.hiddenTitle" : "chat.untitled"),
      excerpt:
        conversationExcerpt(
          conversation.last_message_excerpt,
          t("chat.toolActivity"),
          t("tool.referenceHidden"),
          (toolName) => actionLabel(t, toolName),
        ) || null,
    }));
  const groups = groupConversations(conversations, pinned, now);
  const index = new Map(conversations.map((conversation, position) => [conversation.id, position]));
  return (
    <div className="flex min-h-0 flex-1 flex-col pt-3" data-testid="conversation-list">
      <GroupedList
        label={t("chat.conversations")}
        testId="conversation"
        className="flex-1"
        search={{
          value: search,
          onChange: onSearch,
          label: t("chat.search"),
          testId: "conversation-search",
        }}
        actions={
          <IconButton label={t("chat.new")} data-testid="conversation-new" onClick={onNew}>
            <Plus />
          </IconButton>
        }
        groups={groups.map((group) => ({
          id: group.id,
          label: t(GROUP_LABEL[group.id]),
          items: group.items,
        }))}
        itemKey={(conversation) => conversation.id}
        renderItem={(conversation) => {
          const row = conversationRow(conversation, labels(conversation));
          const position = index.get(conversation.id) ?? 0;
          const isPinned = pinned.has(conversation.id);
          return (
            <GroupedListItem
              testId={`conversation-item-${position}`}
              title={row.title}
              active={activeId === conversation.id}
              onSelect={() => onSelect(conversation.id)}
              meta={formatShortRelativeTime(
                locale,
                activityAt(conversation),
                t("chat.time.now"),
                now.getTime(),
              )}
              lead={
                row.secondary ? (
                  <span className="min-w-0 truncate text-xs text-muted-foreground">
                    {row.secondary}
                  </span>
                ) : undefined
              }
              markers={
                conversation.visibility !== "team" && !row.waiting ? undefined : (
                  <>
                    {conversation.visibility === "team" ? (
                      <Users
                        aria-label={t("chat.visibility.team")}
                        className="size-3.5 text-muted-foreground"
                      />
                    ) : null}
                    {row.waiting ? (
                      <span
                        className="size-2 rounded-full bg-warning"
                        data-testid={`conversation-item-${position}-waiting`}
                      >
                        <span className="sr-only">{t("chat.outcome.awaiting_you")}</span>
                      </span>
                    ) : null}
                  </>
                )
              }
              menu={
                <ActionMenu
                  alwaysMenu
                  quiet
                  size="sm"
                  label={t("chat.itemMenu", { title: row.title })}
                  testId={`conversation-item-${position}-menu`}
                  items={[
                    {
                      label: t(isPinned ? "chat.unpin" : "chat.pin"),
                      testId: `conversation-item-${position}-pin`,
                      onSelect: () => onTogglePin(conversation.id),
                    },
                    ...(onToggleHide
                      ? [
                          {
                            label: t(conversation.hidden ? "chat.unhide" : "chat.hide"),
                            testId: `conversation-item-${position}-hide`,
                            onSelect: () => onToggleHide(conversation),
                          },
                        ]
                      : []),
                  ]}
                />
              }
            />
          );
        }}
        empty={
          failed ? (
            <DataState
              state="error"
              line={failed.title}
              onRetry={failed.onRetry}
              testId="conversation-list-load-failed"
            />
          ) : loading ? (
            <div
              role="status"
              aria-busy="true"
              className="flex flex-col gap-3 px-2 py-2"
              data-testid="conversation-list-loading"
            >
              <span className="sr-only">{t("chat.list.loading")}</span>
              {[0, 1, 2, 3, 4].map((row) => (
                <Skel.Line key={row} className={row % 2 ? "w-2/3" : "w-full"} />
              ))}
            </div>
          ) : (
            <p
              className="px-2 py-2 text-xs text-muted-foreground"
              data-testid={showHidden ? "conversation-hidden-empty" : "conversation-list-empty"}
            >
              {t(
                showHidden
                  ? "chat.hidden.empty"
                  : search.trim()
                    ? "chat.list.noMatch"
                    : "chat.list.empty",
              )}
            </p>
          )
        }
        onLoadMore={
          infinite?.hasNextPage && !failed ? () => void infinite.fetchNextPage() : undefined
        }
        loadMoreLabel={t("chat.list.older")}
        hiddenCount={hiddenCount}
        showHidden={showHidden}
        onToggleHidden={onToggleHidden}
        hiddenLabel={
          showHidden ? t("chat.hidden.back") : t("chat.hidden.count", { count: hiddenCount })
        }
      />
    </div>
  );
}
