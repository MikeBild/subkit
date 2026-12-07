import { Panel, Pill } from "@ui/atoms/pill";
import { Skeleton } from "@ui/atoms/skeleton";
import { SectionHeading } from "@/components/cockpit/patterns";
import type { PersonalNote } from "@/features/notes/api/notes-api";
import { useNotesText } from "@/features/notes/hooks/use-notes-text";
import {
  NOTE_AREA_LABEL,
  NOTE_STATUS_HINT,
  NOTE_STATUS_LABEL,
  type NoteGroup,
  noteTitle,
  sourcesLabel,
} from "@/features/notes/model/notes";

const LIST = "grid gap-5";
const GROUP = "grid gap-2";
const GROUP_HEAD = "grid gap-0.5";
const PANEL = "px-4 py-1";
const ITEM = "flex min-h-11 w-full flex-wrap items-center gap-3 rounded-md py-3 text-left";

export function NotesListSkeleton({ rows = 3 }: { rows?: number }) {
  return (
    <div aria-hidden className={LIST} data-slot="notes-list-skeleton">
      <div className={GROUP}>
        <div className={GROUP_HEAD}>
          <Skeleton className="h-6 w-32" />
          <Skeleton className="h-5 w-64" />
        </div>
        <Panel className={PANEL}>
          <ul className="divide-y">
            {Array.from({ length: rows }, (_, index) => (
              <li key={index} className={ITEM}>
                <span className="flex min-w-0 flex-1 flex-col gap-1">
                  <Skeleton className={index % 2 ? "h-4 w-1/3" : "h-4 w-1/2"} />
                  <Skeleton className="h-3 w-20" />
                </span>
                <Skeleton className="h-5 w-16 shrink-0 rounded-full" />
              </li>
            ))}
          </ul>
        </Panel>
      </div>
    </div>
  );
}

export function NotesList({
  groups,
  onOpen,
}: {
  groups: readonly NoteGroup[];
  onOpen(note: PersonalNote): void;
}) {
  const nt = useNotesText();
  return (
    <div className={LIST} data-testid="notes-list">
      {groups.map((group) => (
        <section
          key={group.status}
          className={GROUP}
          aria-labelledby={`notes-group-${group.status}`}
          data-testid={`notes-group-${group.status}`}
        >
          <div className={GROUP_HEAD}>
            <SectionHeading id={`notes-group-${group.status}`}>
              {nt(NOTE_STATUS_LABEL[group.status])}
            </SectionHeading>
            <p className="text-sm text-muted-foreground">{nt(NOTE_STATUS_HINT[group.status])}</p>
          </div>
          <Panel className={PANEL}>
            <ul className="divide-y">
              {group.notes.map((note) => {
                const sources = sourcesLabel(note.source_count);
                return (
                  <li key={note.id} data-testid={`notes-item-${note.id}`}>
                    <button
                      type="button"
                      onClick={() => onOpen(note)}
                      data-testid={`notes-item-${note.id}-open`}
                      className={`${ITEM} outline-none focus-visible:ring-3 focus-visible:ring-ring/50`}
                    >
                      <span className="min-w-0 flex-1">
                        <span className="block text-sm font-medium [overflow-wrap:anywhere]">
                          {noteTitle(note)}
                        </span>
                        <span className="block text-xs text-muted-foreground">
                          {nt(sources.key, { count: sources.count })}
                        </span>
                      </span>
                      <Pill tone="neutral" className="shrink-0">
                        {nt(NOTE_AREA_LABEL[note.area])}
                      </Pill>
                    </button>
                  </li>
                );
              })}
            </ul>
          </Panel>
        </section>
      ))}
    </div>
  );
}
