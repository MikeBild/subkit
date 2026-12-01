import { useMutation, useQuery } from "@tanstack/react-query";
import { apiCall } from "@/api/call";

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
  password,
  exportMasterKey,
  onSuccess,
}: {
  token: string;
  tenantName: string;
  adminEmail: string;
  password: string;
  exportMasterKey: boolean;
  onSuccess(result: { redirect_to: string; master_key_backup?: string }): void;
}) {
  return useMutation({
    mutationFn: () => {
      return apiCall("post", "/v1/setup/browser", {
        body: {
          token,
          tenant_name: tenantName.trim(),
          admin_email: adminEmail.trim(),
          admin_password: password,
          ...(exportMasterKey ? { export_master_key: true } : {}),
        },
      });
    },
    onSuccess,
  });
}
