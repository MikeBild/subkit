import type { components } from "@cli-core/engine-api/openapi";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { toast } from "sonner";
import { apiCall } from "@/api/call";
import { ActionButton, StatusStrip, Textarea } from "@/components/cockpit/patterns";
import type { ChatForm } from "@/features/chat/model/form";
import { ChatFormCard } from "@/features/chat/ui/form-card";
import { reportFailure } from "@/lib/action-failure";
import { useI18n } from "@/lib/i18n-context";

type PendingTasks = components["schemas"]["ExternalMcpTaskInputsResponse"];

type SchemaProperty = {
  type?: unknown;
  title?: unknown;
  description?: unknown;
  default?: unknown;
  enum?: unknown;
  enumNames?: unknown;
};

function record(value: unknown): Record<string, unknown> | null {
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

export function mcpTaskForm(request: unknown, id: string): ChatForm | null {
  const params = record(record(request)?.params);
  const schema = record(params?.requestedSchema);
  const properties = record(schema?.properties);
  if (!params || typeof params.message !== "string" || schema?.type !== "object" || !properties)
    return null;
  const required = new Set(
    Array.isArray(schema.required) && schema.required.every((name) => typeof name === "string")
      ? schema.required
      : [],
  );
  const fields: ChatForm["fields"] = [];
  for (const [name, raw] of Object.entries(properties)) {
    const property = raw as SchemaProperty;
    const label =
      typeof property.title === "string"
        ? property.title
        : typeof property.description === "string"
          ? property.description
          : name;
    const options =
      Array.isArray(property.enum) && property.enum.every((item) => typeof item === "string")
        ? property.enum
        : null;
    const optionNames =
      Array.isArray(property.enumNames) &&
      property.enumNames.every((item) => typeof item === "string")
        ? property.enumNames
        : null;
    if (options && (!optionNames || optionNames.length !== options.length)) return null;
    if (property.type === "string") {
      fields.push(
        options
          ? {
              name,
              label,
              type: "select",
              options: options.map((value, index) => ({ value, label: optionNames![index]! })),
              ...(typeof property.default === "string" && options.includes(property.default)
                ? { default: property.default }
                : {}),
              required: required.has(name),
            }
          : {
              name,
              label,
              type: "text",
              ...(typeof property.default === "string" ? { default: property.default } : {}),
              required: required.has(name),
            },
      );
    } else if (property.type === "number" || property.type === "integer") {
      fields.push({
        name,
        label,
        type: "number",
        ...(typeof property.default === "number" ? { default: property.default } : {}),
        required: required.has(name),
      });
    } else if (property.type === "boolean") {
      fields.push({
        name,
        label,
        type: "boolean",
        ...(typeof property.default === "boolean" ? { default: property.default } : {}),
        required: required.has(name),
      });
    } else return null;
  }
  return fields.length > 0
    ? {
        id,
        toolCallId: id,
        question: params.message,
        fields,
        expiresAt: "9999-12-31T23:59:59.999Z",
      }
    : null;
}

export function ExternalMcpTaskInput({
  executionId,
  canAnswer,
}: {
  executionId: string;
  canAnswer: boolean;
}) {
  const { t } = useI18n();
  const client = useQueryClient();
  const [answers, setAnswers] = useState<Record<string, string>>({});
  const tasks = useQuery({
    queryKey: ["run-mcp-task-inputs", executionId],
    queryFn: () =>
      apiCall("get", "/v1/executions/{id}/mcp-task-inputs", { path: { id: executionId } }),
    refetchInterval: 2_000,
  });
  const submit = useMutation({
    mutationFn: async (p: {
      taskId: string;
      requestId: string;
      revision: string;
      input: unknown;
    }) =>
      await apiCall("post", "/v1/executions/{id}/mcp-task-inputs/{external_task_id}", {
        path: { id: executionId, external_task_id: p.taskId },
        body: {
          input_request_id: p.requestId,
          input_request_revision: p.revision,
          input: p.input,
        },
      }),
    onSuccess: async () => {
      toast.success(t("runs.mcpTaskInput.sent"));
      await client.invalidateQueries({ queryKey: ["run-mcp-task-inputs", executionId] });
      await client.invalidateQueries({ queryKey: ["run", executionId] });
      await client.invalidateQueries({ queryKey: ["runs"] });
    },
    onError: (error) => reportFailure(t("runs.mcpTaskInput.failed"), error),
  });
  const items = (tasks.data as PendingTasks | undefined)?.items ?? [];
  if (items.length === 0) return null;
  return (
    <div className="flex flex-col gap-2" data-testid="run-detail-mcp-task-input">
      {items.flatMap((task) =>
        task.input_requests.map((request, index) => {
          const key = `${task.id}:${request.id}`;
          const form = mcpTaskForm(request.request, request.id);
          const raw = answers[key] ?? "";
          const pending = submit.isPending && submit.variables?.requestId === request.id;
          let input: unknown = null;
          let valid = raw.trim().length > 0;
          if (valid) {
            try {
              input = JSON.parse(raw);
            } catch {
              valid = false;
            }
          }
          if (form)
            return (
              <ChatFormCard
                key={key}
                form={form}
                busy={submit.isPending}
                error={false}
                title={t("runs.mcpTaskInput.title")}
                submitLabel={t("runs.mcpTaskInput.submit")}
                testId={`run-detail-mcp-task-input-${index}`}
                onAnswer={(_, answer) => {
                  if (answer.declined === true) {
                    submit.mutate({
                      taskId: task.id,
                      requestId: request.id,
                      revision: request.revision,
                      input: { action: "decline" },
                    });
                    return;
                  }
                  const values = answer.values;
                  if (!values || typeof values !== "object") return;
                  submit.mutate({
                    taskId: task.id,
                    requestId: request.id,
                    revision: request.revision,
                    input: { action: "accept", content: values },
                  });
                }}
              />
            );
          return (
            <StatusStrip
              key={key}
              tone="warn"
              testId={`run-detail-mcp-task-input-${index}`}
              line={
                <span className="flex flex-col gap-2">
                  <span className="font-medium">{t("runs.mcpTaskInput.title")}</span>
                  <Textarea
                    aria-label={t("runs.mcpTaskInput.jsonLabel")}
                    value={raw}
                    disabled={!canAnswer || submit.isPending}
                    placeholder='{"value":"…"}'
                    onChange={(event) =>
                      setAnswers((current) => ({ ...current, [key]: event.target.value }))
                    }
                  />
                  {raw.trim() && !valid ? (
                    <span className="text-xs text-muted-foreground">
                      {t("runs.mcpTaskInput.jsonInvalid")}
                    </span>
                  ) : null}
                </span>
              }
              action={
                <ActionButton
                  size="sm"
                  pending={pending}
                  disabled={!canAnswer || !valid || submit.isPending}
                  disabledReason={!canAnswer ? t("runs.mcpTaskInput.forbidden") : undefined}
                  onClick={() =>
                    submit.mutate({
                      taskId: task.id,
                      requestId: request.id,
                      revision: request.revision,
                      input,
                    })
                  }
                  testId={`run-detail-mcp-task-input-${index}-submit`}
                >
                  {t("runs.mcpTaskInput.submit")}
                </ActionButton>
              }
            />
          );
        }),
      )}
    </div>
  );
}
