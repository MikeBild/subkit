import { useQuery } from "@tanstack/react-query";
import { aiSetupKey, readAiSetup } from "@/api/ai-setup";
import { useSession } from "@/app/session";

export function useAiSetup(enabled = true) {
  const { tenant } = useSession();
  return useQuery({
    queryKey: aiSetupKey(tenant.id),
    queryFn: () => readAiSetup(),
    enabled,
  });
}
