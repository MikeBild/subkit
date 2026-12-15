import { useMutation } from "@tanstack/react-query";
import { apiCall } from "@/api/call";

export function useSealedResult() {
  return useMutation({
    mutationFn: (id: string) =>
      apiCall("get", "/v1/executions/{id}/result", { path: { id } }).then(
        (body) => (body as { result?: unknown }).result ?? null,
      ),
  });
}
