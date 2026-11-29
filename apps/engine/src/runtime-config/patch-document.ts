import { containsSecretReference, parseSecretReference } from "@shared/vault-handle.ts";
import {
  bindDesktopOpenAiEndpoint,
  findLeafByPath,
  processBindingRefusal,
  setDeep,
} from "../config/index.ts";
import { RuntimeConfigValidationError } from "./contracts.ts";
import { ownsTenantSettingSecret } from "./secret-reference.ts";

export interface RuntimeConfigPatch {
  changes: Record<string, unknown>;
  scope: "global" | "tenant";
  tenant_id?: string;
  restrict_to_tenant?: string;
  desktopOpenAiBaseUrl?: string;
}

export function applyDocumentPatch(
  document: Record<string, unknown>,
  args: RuntimeConfigPatch,
): void {
  if (args.scope === "tenant" && !args.tenant_id) {
    throw new RuntimeConfigValidationError("tenant_id is required when scope=tenant");
  }
  if (
    args.restrict_to_tenant !== undefined &&
    (args.scope !== "tenant" || args.tenant_id !== args.restrict_to_tenant)
  ) {
    throw new RuntimeConfigValidationError(
      "a tenant-restricted change may only write that tenant's own settings",
    );
  }
  if (args.scope === "global" && args.tenant_id) {
    throw new RuntimeConfigValidationError("tenant_id is only valid when scope=tenant");
  }
  const entries = Object.entries(args.changes);
  if (entries.length === 0)
    throw new RuntimeConfigValidationError("changes must contain at least one dotted setting path");
  for (const [path, value] of entries) {
    const leaf = findLeafByPath(path);
    if (!leaf) throw new RuntimeConfigValidationError(`unknown setting path: ${path}`);
    const processBinding = processBindingRefusal(path);
    if (processBinding) throw new RuntimeConfigValidationError(processBinding);
    const leafScope = leaf.meta.scope ?? "global";
    if (args.scope === "tenant" && leafScope !== "tenant") {
      throw new RuntimeConfigValidationError(
        `${path} has scope=${leafScope} and cannot be changed with scope=${args.scope}`,
      );
    }
    if (leaf.meta.secret && (typeof value !== "string" || !parseSecretReference(value))) {
      throw new RuntimeConfigValidationError(
        `${path} is secret; create a secret version and pass its immutable secret:// reference`,
      );
    }
    if (
      leaf.meta.secret &&
      args.restrict_to_tenant !== undefined &&
      !ownsTenantSettingSecret(value, args.restrict_to_tenant, leaf.path)
    ) {
      throw new RuntimeConfigValidationError(
        `${path} is secret; send the plaintext value so the engine stores it as this workspace's own secret`,
      );
    }
    if (!leaf.meta.secret && containsSecretReference(value)) {
      throw new RuntimeConfigValidationError(
        `${path} is not secret and cannot contain a secret:// reference`,
      );
    }
    const targetPath =
      args.scope === "tenant" ? ["tenants", args.tenant_id!, ...leaf.path] : leaf.path;
    setDeep(document, targetPath, value);
  }
  if (args.desktopOpenAiBaseUrl !== undefined) {
    bindDesktopOpenAiEndpoint(
      document,
      args.restrict_to_tenant,
      args.desktopOpenAiBaseUrl,
      args.changes,
    );
  }
}
