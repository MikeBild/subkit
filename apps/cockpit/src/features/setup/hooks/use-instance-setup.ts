import { useMutation, useQuery } from "@tanstack/react-query";
import { apiCall } from "@/api/call";

export interface InstanceAiAccess {
  provider: string;
  baseUrl: string;
  model: string;
  apiKey: string;
  presetId: string;
}

export function useInstanceSetupStatus() {
  return useQuery({
    queryKey: ["instance-setup-status"],
    queryFn: () => apiCall("get", "/v1/setup", {}),
    retry: false,
  });
}

export function useInstanceSetupComplete({
  token,
  tenantName,
  adminEmail,
  aiAccess,
  password,
  exportMasterKey,
  onSuccess,
}: {
  token: string;
  tenantName: string;
  adminEmail: string;
  aiAccess: InstanceAiAccess | null;
  password: string;
  exportMasterKey: boolean;
  onSuccess(result: { redirect_to: string; master_key_backup?: string }): void;
}) {
  return useMutation({
    mutationFn: () => {
      if (!aiAccess) throw new Error("Choose AI access before completing setup.");
      return apiCall("post", "/v1/setup/browser", {
        body: {
          token,
          tenant_name: tenantName.trim(),
          admin_email: adminEmail.trim(),
          llm_provider: aiAccess.provider as
            | "anthropic"
            | "openai"
            | "gemini"
            | "azure"
            | "bedrock"
            | "vertex"
            | "openai_compatible"
            | "anthropic_compatible"
            | "ollama",
          llm_api_key: aiAccess.apiKey,
          ...(aiAccess.presetId !== "other-openai" ? { llm_preset_id: aiAccess.presetId } : {}),
          ...(aiAccess.model.trim() ? { llm_model: aiAccess.model.trim() } : {}),
          ...(["openai_compatible", "anthropic_compatible", "ollama"].includes(aiAccess.provider)
            ? { llm_base_url: aiAccess.baseUrl.trim() }
            : {}),
          admin_password: password,
          ...(exportMasterKey ? { export_master_key: true } : {}),
        },
      });
    },
    onSuccess,
  });
}
