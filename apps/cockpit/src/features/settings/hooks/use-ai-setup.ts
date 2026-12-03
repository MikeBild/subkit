import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { type AiSetupTarget, aiSetupKey, readAiSetup, writeAiSelection } from "@/api/ai-setup";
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

export function useAiSelection() {
  const { tenant } = useSession();
  const client = useQueryClient();
  return useMutation({
    mutationFn: (next: { primary: AiSetupTarget; fallback: AiSetupTarget | null }) =>
      writeAiSelection(next.primary, next.fallback),
    onSuccess: (data) => {
      client.setQueryData(aiSetupKey(tenant.id), data);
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
