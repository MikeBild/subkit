import { MarkdownEditor } from "@ui/organisms/markdown-editor";
import { useEffect, useState } from "react";
import {
  dialogFailure,
  Field,
  FieldError,
  FieldLabel,
  FormDialog,
} from "@/components/cockpit/patterns";
import type { PersonalNote } from "@/features/notes/api/notes-api";
import { useNotesText } from "@/features/notes/hooks/use-notes-text";
import { editProblem, noteErrorKey } from "@/features/notes/model/notes";

export function NoteEditDialog({
  note,
  pending,
  failure,
  onClose,
  onSave,
}: {
  note: PersonalNote | null;
  pending: boolean;
  failure: unknown;
  onClose(): void;
  onSave(text: string): void;
}) {
  const nt = useNotesText();
  const [text, setText] = useState("");
  const [touched, setTouched] = useState(false);
  const noteId = note?.id ?? null;
  const noteText = note?.text ?? "";
  useEffect(() => {
    if (noteId === null) return;
    setText(noteText);
    setTouched(false);
  }, [noteId, noteText]);
  const problem = editProblem(text);
  const error =
    touched && problem
      ? nt(problem.key, problem.max === undefined ? {} : { max: problem.max })
      : null;
  return (
    <FormDialog
      open={note !== null}
      onOpenChange={(next) => {
        if (!next) onClose();
      }}
      title={nt("notes.edit.title")}
      description={nt("notes.edit.description")}
      submit={{ label: nt("notes.edit.submit"), pending, testId: "notes-edit-submit" }}
      onSubmit={() => {
        setTouched(true);
        if (!problem) onSave(text.trim());
      }}
      error={failure ? dialogFailure(nt(noteErrorKey(failure)), failure) : null}
      size="document"
      testId="notes-edit-dialog"
    >
      <Field>
        <FieldLabel htmlFor="notes-edit-text">{nt("notes.edit.label")}</FieldLabel>
        <MarkdownEditor
          id="notes-edit-text"
          label={nt("notes.edit.label")}
          value={text}
          onChange={setText}
          invalid={error !== null}
          minHeight={200}
          testId="notes-edit-editor"
        />
        {error ? <FieldError>{error}</FieldError> : null}
      </Field>
    </FormDialog>
  );
}
