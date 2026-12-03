import { absolute } from "@/app/links";
import { Button, ChatCard } from "@/components/cockpit/patterns";
import { useNotesText } from "@/features/notes/hooks/use-notes-text";
import { NOT_KEPT_LABEL, type NoteResult } from "@/features/notes/model/note-result";
import { NOTES_PATH, noteHref } from "@/features/notes/model/notes";

export function NoteResultCard({ result, testId }: { result: NoteResult; testId: string }) {
  const nt = useNotesText();
  if (result.outcome === "kept") {
    const [first] = result.notes;
    return (
      <ChatCard
        testId={testId}
        title={nt("notes.result.kept")}
        action={
          first ? (
            <Button asChild variant="outline" className="w-full sm:w-auto">
              <a
                href={absolute(result.notes.length === 1 ? noteHref(first.id) : NOTES_PATH)}
                data-testid={`${testId}-open`}
              >
                {nt(result.notes.length === 1 ? "notes.result.open" : "notes.result.openAll")}
              </a>
            </Button>
          ) : null
        }
      >
        <ul className="grid gap-1 text-sm" data-testid={`${testId}-notes`}>
          {result.notes.map((note) => (
            <li key={note.id} className="[overflow-wrap:anywhere]">
              {note.abstract}
            </li>
          ))}
        </ul>
      </ChatCard>
    );
  }
  if (result.outcome === "nothing_kept")
    return (
      <ChatCard testId={testId} title={nt("notes.result.nothingKept")} action={null}>
        <ul className="grid gap-1 text-sm text-muted-foreground" data-testid={`${testId}-reasons`}>
          {result.reasons.map((reason) => (
            <li key={reason}>{nt(NOT_KEPT_LABEL[reason])}</li>
          ))}
        </ul>
      </ChatCard>
    );
  return (
    <ChatCard
      testId={testId}
      title={nt("notes.result.nothingKept")}
      line={nt(
        result.code === "notes_switched_off"
          ? "notes.result.switchedOff"
          : "notes.result.writerFailed",
      )}
      action={null}
    />
  );
}
