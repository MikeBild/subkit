import type { AuditActorType } from "../../audit/index.ts";
import type { Db } from "../../db/index.ts";
import type { RequestSource } from "../../observability/index.ts";
import {
  type ExternalMcpSkillImportResult,
  importExternalMcpSkillPackage,
} from "../persistence/skill-import.ts";
import { getMcpConnector } from "./registry.ts";
import { discoverMcpSkills, openMcpSession } from "./session.ts";

export async function discoverAndImportMcpSkills(args: {
  db: Db;
  tenant_id: string;
  connector_id: string;
  actor_id: string | null;
  actor_type?: AuditActorType;
  request_source: RequestSource;
}): Promise<ExternalMcpSkillImportResult[]> {
  const connector = await getMcpConnector(args.db, args.tenant_id, args.connector_id);
  if (!connector?.enabled) throw new Error("MCP connector not found or disabled");
  const session = await openMcpSession(
    args.db,
    args.tenant_id,
    connector,
    connector.environment,
    args.request_source,
    undefined,
    args.actor_id,
  );
  try {
    const packages = await discoverMcpSkills(session.client);
    return await Promise.all(
      packages.map((skill) =>
        importExternalMcpSkillPackage(args.db, args.tenant_id, args.actor_id, args.actor_type, {
          ...skill,
          connector_id: args.connector_id,
        }),
      ),
    );
  } finally {
    await session.client.close();
  }
}
