import { setConfigKey } from "../config/index.ts";

export async function setWorkspaceModel(
  tenantId: string,
  primary: string,
  fallback?: string,
): Promise<void> {
  await setConfigKey("llm.model", primary, { tenantId, force: true });
  if (fallback !== undefined) {
    await setConfigKey("llm.fallback_model", fallback, { tenantId, force: true });
  }
}
