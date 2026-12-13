import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useMemo } from "react";
import { toast } from "sonner";
import { type ConversationDetail, setConversationModel } from "@/api/client";
import { useSession } from "@/app/session";
import { useI18n } from "@/lib/i18n-context";
import { chatModelSelection } from "../model/chat-models";

export function useConversationModel(conversation: ConversationDetail["conversation"] | undefined) {
  const { t } = useI18n();
  const session = useSession();
  const queryClient = useQueryClient();
  const models = session.ai_access?.chat_models;
  const selection = useMemo(
    () => chatModelSelection(models, conversation?.model ?? session.ai_access?.model ?? null),
    [models, conversation?.model, session.ai_access?.model],
  );
  const conversationId = conversation?.id ?? null;
  const change = useMutation({
    mutationFn: (model: string) => setConversationModel(conversationId ?? "", model),
    onSuccess: (updated) => {
      queryClient.setQueryData<ConversationDetail>(["conversation", updated.id], (detail) =>
        detail
          ? { ...detail, conversation: { ...detail.conversation, model: updated.model } }
          : detail,
      );
      const name = selection.choices.find((choice) => choice.model === updated.model)?.name;
      if (name) toast.success(t("chat.composer.modelChanged", { model: name }));
    },
    onError: () => toast.error(t("chat.composer.modelChangeFailed")),
  });
  const canChange = Boolean(conversationId) && session.permissions.includes("conversation:write");
  return {
    selection,
    onChange: canChange ? (model: string) => change.mutate(model) : undefined,
    changing: change.isPending,
  };
}
