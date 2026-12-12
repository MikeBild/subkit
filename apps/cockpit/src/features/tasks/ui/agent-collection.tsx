import type { CollectionModel } from "@ui/hooks/use-collection";
import { Collection, type CollectionEntry } from "@ui/organisms/collection";
import { useI18n } from "@/lib/i18n-context";
import { type AgentRow, agentBadge } from "../model/agent-collection";

export function AgentCollection({
  model,
  loading = false,
  onOpen,
}: {
  model: CollectionModel<AgentRow>;
  loading?: boolean;
  onOpen(row: AgentRow): void;
}) {
  const { t, dateTime } = useI18n();
  const entry = (row: AgentRow): CollectionEntry => {
    const badge = agentBadge(row.task);
    return {
      title: row.title,
      sub: row.category,
      chain: row.chain,
      bars: row.bars,
      meta: row.task.next_start_at ? dateTime(row.task.next_start_at) : undefined,
      state: badge
        ? {
            label: t(badge.label),
            tone: badge.tone,
            hint: badge.hint ? t(badge.hint) : undefined,
          }
        : undefined,
      onOpen: () => onOpen(row),
    };
  };
  return <Collection model={model} entry={entry} loading={loading} />;
}
