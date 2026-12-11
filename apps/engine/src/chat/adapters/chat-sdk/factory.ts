import { getConfig } from "../../../config/index.ts";
import type { Db } from "../../../db/index.ts";
import { withSystemScope } from "../../../db/index.ts";
import { absoluteLink } from "../../decisions/blocks.ts";
import { tenantLanguage } from "../../decisions/persistence/subject.ts";
import type { GatewayBinding } from "./gateway.ts";

export function cockpitConversationLink(conversation_id: string): string | undefined {
  const base = getConfig().server.public_base_url ?? "";
  return absoluteLink(base, `/cockpit/chat/${encodeURIComponent(conversation_id)}`) ?? undefined;
}

export function cockpitHomeLink(): string | undefined {
  const base = getConfig().server.public_base_url ?? "";
  return absoluteLink(base, "/cockpit") ?? undefined;
}

export async function gatewayBinding(
  db: Db,
  tenant_id: string,
  workspace_row_id: string | null,
): Promise<GatewayBinding> {
  const locale = await withSystemScope(db, "chat gateway locale", (tx) =>
    tenantLanguage(tx, tenant_id),
  );
  return { tenant_id, workspace_row_id, locale };
}
