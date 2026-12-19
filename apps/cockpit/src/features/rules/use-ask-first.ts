import { useMutation, useQueryClient } from "@tanstack/react-query";
import { SETUP_KEY, type Setup, useSetup, writeSetup } from "@/api/setup";

export type AskFirstChoice = boolean | null;

export function useAskFirst(onFailed: (error: unknown) => void) {
  const client = useQueryClient();
  const setup = useSetup();
  const change = useMutation({
    mutationFn: (choice: AskFirstChoice) => writeSetup({ ask_before_writing: choice }),
    onSuccess: (stored: Setup) => client.setQueryData(SETUP_KEY, stored),
    onError: onFailed,
  });
  const shown = askFirstShown(setup.data);
  const pending = change.isPending ? change.variables : undefined;
  return {
    followsWorkspace: pending === undefined ? shown.followsWorkspace : pending === null,
    askFirst:
      pending === undefined
        ? shown.askFirst
        : pending === null
          ? (setup.data?.recommended?.ask_before_writing ?? shown.askFirst)
          : pending,
    ready: setup.data !== undefined,
    saving: change.isPending,
    change: (choice: AskFirstChoice) => change.mutate(choice),
  };
}

export function askFirstShown(
  setup: Pick<Setup, "ask_before_writing" | "ask_before_writing_chosen"> | undefined,
): { askFirst: boolean; followsWorkspace: boolean } {
  if (!setup) return { askFirst: false, followsWorkspace: false };
  return {
    askFirst: setup.ask_before_writing,
    followsWorkspace: !setup.ask_before_writing_chosen,
  };
}
