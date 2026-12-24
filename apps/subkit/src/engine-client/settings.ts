import type { components } from "@cli-core/engine-api/openapi.d.ts";
import { AUDIT_SOURCE_HEADER, type AuditSource } from "@shared/audit-source.ts";
import type { EngineClient } from "../engine-client.ts";
import type { ApiBody } from "./http.ts";

type Schemas = components["schemas"];

const SUBKIT_CLI_AUDIT_SOURCE = "sk_cli" satisfies AuditSource;

export type SettingLeafMeta = Schemas["SettingLeafMeta"];

export type SettingSource = SettingLeafMeta["source"];

export type SettingLeafEntry = Schemas["SettingLeafEntry"];

export type SettingsListResponse = Pick<Schemas["SettingsListResponse"], "items" | "diagnostics">;

export type SettingPutResult = Schemas["SettingPutResult"];

export type CreateAiConnectionBody = Schemas["CreateAiConnectionBody"];

export type UpdateAiConnectionBody = Schemas["UpdateAiConnectionBody"];

export type EngineRestartStatus = Schemas["EngineRestartStatus"];

export type EngineRestartAccepted = Schemas["EngineRestartAccepted"];

export type AiSetup = Schemas["AiSetup"];
export type AiSetupTarget = NonNullable<AiSetup["selection"]["primary"]>;
export type SpendLimit = Schemas["SpendLimit"];
export type WorkspaceApprovalRules = Schemas["WorkspaceExternalApprovals"];
export type WorkspaceApprovalClasses = Schemas["WorkspaceApprovalClasses"];
export type WorkspaceEffectiveApproval = Schemas["WorkspaceEffectiveApproval"];
export interface WorkspaceApprovalRulesProposal {
  expected_tenant_id: string;
  revision: number;
  rules: WorkspaceApprovalRules["rules"];
  adopt: string[];
}
export type WorkspaceApprovalClassesProposal =
  | { profile: "careful" | "standard" | "quick" }
  | { classes: WorkspaceApprovalClasses["classes"] };

export const settingsMethods = {
  async getAiSetup(this: EngineClient, refresh = false): Promise<AiSetup> {
    const { data } = await this.api.GET("/v1/settings/ai/setup", {
      params: { query: refresh ? { refresh: "true" } : {} },
    });
    return data as AiSetup;
  },

  async putAiSelection(
    this: EngineClient,
    primary: AiSetupTarget,
    fallback: AiSetupTarget | null,
  ): Promise<AiSetup> {
    const { data } = await this.api.PUT("/v1/settings/ai/selection", {
      body: { primary, fallback },
    });
    return data as AiSetup;
  },

  async getSpendLimit(this: EngineClient): Promise<SpendLimit> {
    const { data } = await this.api.GET("/v1/workspace/spend-limit");
    return data as SpendLimit;
  },

  async putSpendLimit(this: EngineClient, limit_usd: number): Promise<SpendLimit> {
    const { data } = await this.api.PUT("/v1/workspace/spend-limit", { body: { limit_usd } });
    return data as SpendLimit;
  },

  async listAiRoles(this: EngineClient): Promise<Schemas["AiRoleRoutes"]> {
    const { data } = await this.api.GET("/v1/settings/ai/roles");
    return data as Schemas["AiRoleRoutes"];
  },

  async setAiRole(
    this: EngineClient,
    role: Schemas["AiRoleRoute"]["role"],
    targets: Schemas["AiRoleRouteBody"]["targets"],
  ): Promise<Schemas["AiRoleRoute"]> {
    const { data } = await this.api.PUT("/v1/settings/ai/roles/{role}", {
      params: { path: { role } },
      body: { targets },
    });
    return data as Schemas["AiRoleRoute"];
  },

  async testAiConnection(
    this: EngineClient,
    id: string,
    body: Schemas["TestAiConnectionBody"],
  ): Promise<Schemas["AiConnectionTestReport"]> {
    const { data } = await this.api.POST("/v1/settings/ai/connections/{id}/test", {
      params: { path: { id } },
      body,
    });
    return data as Schemas["AiConnectionTestReport"];
  },

  async listAiConnectionModels(
    this: EngineClient,
    id: string,
    model?: string,
  ): Promise<Schemas["AiConnectionModels"]> {
    const { data } = await this.api.GET("/v1/settings/ai/connections/{id}/models", {
      params: { path: { id }, ...(model ? { query: { model } } : {}) },
    });
    return data as Schemas["AiConnectionModels"];
  },
  async listAiConnections(this: EngineClient): Promise<Schemas["AiConnections"]> {
    const { data } = await this.api.GET("/v1/settings/ai/connections");
    return data as Schemas["AiConnections"];
  },

  async createAiConnection(
    this: EngineClient,
    body: CreateAiConnectionBody,
  ): Promise<Schemas["AiConnection"]> {
    const { data } = await this.api.POST("/v1/settings/ai/connections", { body });
    return data as Schemas["AiConnection"];
  },

  async updateAiConnection(
    this: EngineClient,
    id: string,
    body: UpdateAiConnectionBody,
  ): Promise<Schemas["AiConnection"]> {
    const { data } = await this.api.PATCH("/v1/settings/ai/connections/{id}", {
      params: { path: { id } },
      body,
    });
    return data as Schemas["AiConnection"];
  },

  async deleteAiConnection(
    this: EngineClient,
    id: string,
  ): Promise<Schemas["AiConnectionDeletion"]> {
    const { data } = await this.api.DELETE("/v1/settings/ai/connections/{id}", {
      params: { path: { id } },
    });
    return data as Schemas["AiConnectionDeletion"];
  },

  async discoverLocalAiModels(this: EngineClient): Promise<Schemas["LocalAiModels"]> {
    const { data } = await this.api.POST("/v1/settings/ai/local-models");
    return data as Schemas["LocalAiModels"];
  },

  async requestEngineRestart(this: EngineClient): Promise<EngineRestartAccepted> {
    const { data } = await this.api.POST("/v1/system/restart");
    return data as EngineRestartAccepted;
  },

  async getEngineRestartStatus(this: EngineClient): Promise<EngineRestartStatus> {
    const { data } = await this.api.GET("/v1/system/restart-status");
    return data as EngineRestartStatus;
  },

  async listSettings(
    this: EngineClient,
    opts: { tenant?: string } = {},
  ): Promise<Schemas["SettingsListResponse"]> {
    const { data } = await this.api.GET("/v1/settings", {
      params: { query: opts.tenant ? { tenant: opts.tenant } : {} },
    });
    return data as Schemas["SettingsListResponse"];
  },

  async getSetting(
    this: EngineClient,
    path: string,
    opts: { tenant?: string } = {},
  ): Promise<SettingLeafEntry> {
    const { data } = await this.api.GET("/v1/settings/{path}", {
      params: { path: { path }, query: opts.tenant ? { tenant: opts.tenant } : {} },
    });
    return data as SettingLeafEntry;
  },

  async setSetting(
    this: EngineClient,
    path: string,
    value: unknown,
    opts: { tenant?: string; force?: boolean } = {},
  ): Promise<SettingPutResult> {
    const body: ApiBody<"/v1/settings/{path}", "put"> = opts.force
      ? { value, force: true }
      : { value };
    const { data } = await this.api.PUT("/v1/settings/{path}", {
      params: {
        path: { path },
        query: opts.tenant ? { tenant: opts.tenant } : {},
        header: { [AUDIT_SOURCE_HEADER]: SUBKIT_CLI_AUDIT_SOURCE },
      },
      body,
    });
    return data as SettingPutResult;
  },
  async getWorkspaceApprovalRules(this: EngineClient): Promise<WorkspaceApprovalRules> {
    const { data } = await this.api.GET("/v1/workspace/approval-rules", {});
    return data as WorkspaceApprovalRules;
  },

  async getWorkspaceApprovalClasses(this: EngineClient): Promise<WorkspaceApprovalClasses> {
    const { data } = await this.api.GET("/v1/workspace/approval-classes", {});
    return data as WorkspaceApprovalClasses;
  },

  async getEffectiveApproval(
    this: EngineClient,
    target: { connector_id: string; operation?: string },
  ): Promise<WorkspaceEffectiveApproval> {
    const { data } = await this.api.GET("/v1/workspace/approval-rules/effective", {
      params: { query: target },
    });
    return data as WorkspaceEffectiveApproval;
  },
  async proposeWorkspaceApprovalRules(
    this: EngineClient,
    body: WorkspaceApprovalRulesProposal,
  ): Promise<WorkspaceApprovalRules> {
    const { data } = await this.api.PUT("/v1/workspace/approval-rules", {
      headers: { [AUDIT_SOURCE_HEADER]: SUBKIT_CLI_AUDIT_SOURCE },
      body: body as never,
    });
    return data as WorkspaceApprovalRules;
  },

  async proposeWorkspaceApprovalClasses(
    this: EngineClient,
    body: WorkspaceApprovalClassesProposal,
  ): Promise<WorkspaceApprovalClasses> {
    const { data } = await this.api.PUT("/v1/workspace/approval-classes", {
      headers: { [AUDIT_SOURCE_HEADER]: SUBKIT_CLI_AUDIT_SOURCE },
      body: body as never,
    });
    return data as WorkspaceApprovalClasses;
  },
};
