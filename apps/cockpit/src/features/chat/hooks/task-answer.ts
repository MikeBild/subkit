import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import {
  type ChoiceAnswer,
  respondToChatApproval,
  respondToChatChoice,
  respondToChatForm,
  respondToChatSelection,
} from "@/api/client";
import { invalidationBatcher } from "@/app/invalidation-batcher";
import { taskKeys } from "@/features/tasks";

type Answer =
  | { kind: "approval"; id: string; confirmed: boolean }
  | {
      kind: "selection";
      id: string;
      output: { confirmed: boolean; partial?: boolean; approved_indices?: number[] };
    }
  | { kind: "choice"; id: string; choice: ChoiceAnswer }
  | { kind: "form"; id: string; output: Record<string, unknown> };

function send(conversationId: string, answer: Answer, onAccepted: () => void) {
  switch (answer.kind) {
    case "approval":
      return respondToChatApproval(conversationId, answer.id, answer.confirmed, onAccepted);
    case "selection":
      return respondToChatSelection(conversationId, answer.id, answer.output, onAccepted);
    case "choice":
      return respondToChatChoice(conversationId, answer.id, answer.choice, onAccepted);
    case "form":
      return respondToChatForm(conversationId, answer.id, answer.output, onAccepted);
  }
}

export function useTaskAnswer(conversationId: string, onAnswered?: () => void) {
  const client = useQueryClient();
  const [accepted, setAccepted] = useState<string | null>(null);
  const refresh = () =>
    Promise.all([
      client.invalidateQueries({ queryKey: ["conversation", conversationId] }),
      client.invalidateQueries({ queryKey: taskKeys.details }),
      client.invalidateQueries({ queryKey: taskKeys.lists }),
      client.invalidateQueries({ queryKey: taskKeys.runDetails }),
      invalidationBatcher(client).now([["attention"]]),
    ]);
  const answer = useMutation({
    mutationFn: (input: Answer) => {
      let told = false;
      const accept = () => {
        if (told) return;
        told = true;
        setAccepted(input.id);
        onAnswered?.();
      };
      return send(conversationId, input, accept).then((run) => {
        accept();
        return run;
      });
    },
    onSettled: refresh,
  });
  return { accepted, answer };
}
