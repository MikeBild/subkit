import type { components } from "@cli-core/engine-api/openapi.d.ts";
import type { InvokeEnvironment } from "@shared/invoke-snippet.ts";
import type { EngineClient } from "../engine-client.ts";
import {
  type ResolveWriteBody,
  ResolveWriteBodySchema,
  type ResolveWriteResponse,
  ResolveWriteResponseSchema,
} from "../lib/uncertain-write.ts";
import type { ApiBody, ApiQuery } from "./http.ts";

type Schemas = components["schemas"];

export type ExecutionCost = Schemas["ExecutionCost"];
export type RunEnvironment = InvokeEnvironment;
export type RunExecutionBody = ApiBody<"/v1/executions", "post">;
export type ExecutionRunDraftDefinition = Schemas["ExecutionRunDraftDefinition"];
export type RunExecutionStepSummary = Schemas["ExecutionRunStepSummary"];
export type ConnectorResolutionSummary = Schemas["ConnectorResolutionSummary"];
export type RunExecutionResponse = Schemas["ExecutionRunResponse"];
export type ExecutionListQuery = ApiQuery<"/v1/executions", "get">;
export type ExecutionListItem = Schemas["ExecutionListItem"];
export type ExecutionDetail = Schemas["ExecutionDetail"];
export type ExecutionStep = Schemas["ExecutionStep"];
export type RerunExecutionBody = ApiBody<"/v1/executions/{id}/rerun", "post">;
export type ExternalMcpTaskInputBody = ApiBody<
  "/v1/executions/{id}/mcp-task-inputs/{external_task_id}",
  "post"
>;

export const executionsMethods = {
  async runExecution(
    this: EngineClient,
    body: RunExecutionBody,
    opts: { environment?: RunEnvironment } = {},
  ): Promise<RunExecutionResponse> {
    const { data } = await this.api.POST("/v1/executions", {
      params: { header: opts.environment ? { "x-subkit-environment": opts.environment } : {} },
      body,
    });
    return data as RunExecutionResponse;
  },

  async listExecutions(
    this: EngineClient,
    query: ExecutionListQuery = {},
  ): Promise<Schemas["ExecutionListResponse"]> {
    const { data } = await this.api.GET("/v1/executions", { params: { query } });
    return data as Schemas["ExecutionListResponse"];
  },
  async getExecution(this: EngineClient, id: string): Promise<ExecutionDetail> {
    const { data } = await this.api.GET("/v1/executions/{id}", { params: { path: { id } } });
    return data as ExecutionDetail;
  },
  async executionSteps(
    this: EngineClient,
    id: string,
  ): Promise<Schemas["ExecutionStepListResponse"]> {
    const { data } = await this.api.GET("/v1/executions/{id}/steps", { params: { path: { id } } });
    return data as Schemas["ExecutionStepListResponse"];
  },
  async executionCost(this: EngineClient, id: string): Promise<ExecutionCost> {
    const { data } = await this.api.GET("/v1/executions/{id}/cost", { params: { path: { id } } });
    return data as ExecutionCost;
  },
  async abortExecution(this: EngineClient, id: string): Promise<void> {
    await this.api.POST("/v1/executions/{id}/cancel", { params: { path: { id } } });
  },
  async resolveExecutionWrite(
    this: EngineClient,
    id: string,
    body: ResolveWriteBody,
  ): Promise<ResolveWriteResponse> {
    const data = await this.request(
      "POST",
      `/v1/executions/${encodeURIComponent(id)}/resolve-write`,
      ResolveWriteBodySchema.parse(body),
    );
    return ResolveWriteResponseSchema.parse(data ?? {});
  },
  async externalMcpTaskInputs(this: EngineClient, id: string) {
    const { data } = await this.api.GET("/v1/executions/{id}/mcp-task-inputs", {
      params: { path: { id } },
    });
    return data as Schemas["ExternalMcpTaskInputsResponse"];
  },
  async submitExternalMcpTaskInput(
    this: EngineClient,
    id: string,
    externalTaskId: string,
    body: ExternalMcpTaskInputBody,
  ): Promise<void> {
    await this.api.POST("/v1/executions/{id}/mcp-task-inputs/{external_task_id}", {
      params: { path: { id, external_task_id: externalTaskId } },
      body,
    });
  },
  streamExecution(this: EngineClient, id: string): Promise<Response> {
    return this.stream(`/v1/executions/${encodeURIComponent(id)}/stream`);
  },
  async rerunExecution(
    this: EngineClient,
    id: string,
    body: Omit<RerunExecutionBody, "request_source"> = {},
  ): Promise<RunExecutionResponse> {
    const { data } = await this.api.POST("/v1/executions/{id}/rerun", {
      params: { path: { id } },
      body: { ...body, request_source: "cli" },
    });
    return data as RunExecutionResponse;
  },
};
