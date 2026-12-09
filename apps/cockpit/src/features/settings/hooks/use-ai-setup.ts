import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  type AiSelectionOptions,
  type AiSetupTarget,
  aiSelectionCheckKey,
  aiSetupKey,
  readAiSelectionCheck,
  readAiSetup,
  writeAiSelection,
} from "@/api/ai-setup";
import { apiCall } from "@/api/call";
import { useSession } from "@/app/session";

export function useAiSetup(enabled = true) {
  const { tenant } = useSession();
  return useQuery({
    queryKey: aiSetupKey(tenant.id),
    queryFn: () => readAiSetup(),
    enabled,
  });
}

export const MODEL_CHECK_POLL_MS = 3_000;

export function useAiSelectionCheck(enabled = true) {
  const { tenant } = useSession();
  return useQuery({
    queryKey: aiSelectionCheckKey(tenant.id),
    queryFn: () => readAiSelectionCheck(),
    enabled,
    refetchInterval: (query) =>
      query.state.data?.status === "pending" ? MODEL_CHECK_POLL_MS : false,
  });
}

export function useAiSelection() {
  const { tenant } = useSession();
  const client = useQueryClient();
  return useMutation({
    mutationFn: (
      next: { primary: AiSetupTarget; fallback: AiSetupTarget | null } & AiSelectionOptions,
    ) =>
      writeAiSelection(next.primary, next.fallback, {
        ...(next.check ? { check: next.check } : {}),
        ...(next.switched_from ? { switched_from: next.switched_from } : {}),
      }),
    onSuccess: ({ check, ...data }) => {
      client.setQueryData(aiSetupKey(tenant.id), data);
      client.setQueryData(aiSelectionCheckKey(tenant.id), check);
      return client.invalidateQueries({ queryKey: ["admin", "settings"] });
    },
  });
}

export function useRemoveAiConnection(id: string, onError: (caught: unknown) => void) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: () => apiCall("delete", "/v1/settings/ai/connections/{id}", { path: { id } }),
    onSuccess: () =>
      Promise.all([
        client.invalidateQueries({ queryKey: ["ai-setup"] }),
        client.invalidateQueries({ queryKey: ["admin", "settings"] }),
      ]),
    onError,
  });
}

export function useReloadAiSetup() {
  const { tenant } = useSession();
  const client = useQueryClient();
  return async () => client.setQueryData(aiSetupKey(tenant.id), await readAiSetup(true));
}
