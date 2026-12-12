import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@ui/organisms/dialog";
import { dialogWidthClass } from "@ui/organisms/dialog-frame";
import { MarkdownEditor, MarkdownEditorSkeleton } from "@ui/organisms/markdown-editor";
import { useState } from "react";
import { Button } from "@/components/cockpit/patterns/controls";
import { DataState } from "@/components/cockpit/patterns/data-state";
import { useI18n } from "@/lib/i18n-context";
import { useFileText } from "../hooks/use-file-text";
import { useMarkdownRefs } from "../queries";

type SaveState = { status: "idle" } | { status: "saving" } | { status: "failed" };

export function textBase64(text: string): string {
  let binary = "";
  for (const byte of new TextEncoder().encode(text)) binary += String.fromCharCode(byte);
  return btoa(binary);
}

export function FileTextDialog({
  open,
  fileId,
  name,
  load,
  save,
  onClose,
  onSaved,
}: {
  open: boolean;
  fileId: string;
  name: string;
  load(): Promise<string>;
  save(text: string): Promise<void>;
  onClose(): void;
  onSaved(): void;
}) {
  const { t } = useI18n();
  const refs = useMarkdownRefs();
  const content = useFileText(fileId, open, load);
  const [draft, setDraft] = useState<string | null>(null);
  const [state, setState] = useState<SaveState>({ status: "idle" });
  const value = draft ?? content.data ?? "";
  const close = () => {
    setDraft(null);
    setState({ status: "idle" });
    onClose();
  };
  const submit = async () => {
    setState({ status: "saving" });
    try {
      await save(value);
      setDraft(null);
      setState({ status: "idle" });
      onSaved();
    } catch {
      setState({ status: "failed" });
    }
  };
  return (
    <Dialog open={open} onOpenChange={(next) => (next ? undefined : close())}>
      <DialogContent className={dialogWidthClass("document")} data-testid="kn-files-text-dialog">
        <DialogHeader>
          <DialogTitle>{t("kn.files.editText")}</DialogTitle>
          <DialogDescription>{name}</DialogDescription>
        </DialogHeader>
        <form
          className="flex flex-col gap-4"
          onSubmit={(event) => {
            event.preventDefault();
            void submit();
          }}
        >
          {content.isError ? (
            <p role="alert" className="text-sm text-destructive-ink">
              {t("kn.files.textLoadFailed")}
            </p>
          ) : content.isPending ? (
            <DataState
              state="loading"
              line={t("platform.inProgress")}
              skeleton={<MarkdownEditorSkeleton />}
              testId="kn-files-text-loading"
            />
          ) : (
            <MarkdownEditor
              id="kn-files-text"
              label={name}
              value={value}
              onChange={setDraft}
              refs={refs}
              testId="kn-files-text-editor"
            />
          )}
          {state.status === "failed" ? (
            <p
              role="alert"
              className="text-sm text-destructive-ink"
              data-testid="kn-files-text-failed"
            >
              {t("kn.files.textSaveFailed")}
            </p>
          ) : null}
          <DialogFooter>
            <Button
              data-testid="kn-files-text-cancel"
              type="button"
              variant="ghost"
              onClick={close}
            >
              {t("common.cancel")}
            </Button>
            <Button
              data-testid="kn-files-text-save"
              type="submit"
              disabled={!content.isSuccess || state.status === "saving" || draft === null}
            >
              {t("kn.save")}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
