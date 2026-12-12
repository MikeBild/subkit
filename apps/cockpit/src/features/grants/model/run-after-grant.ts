import { buildFormSchemaInput, type FormInput, formValuesFromInput } from "@/lib/schema-form";
import { inputForm } from "@/lib/workflow-inputs";

export type RunAfterGrant =
  | { kind: "start"; input: FormInput | undefined }
  | { kind: "ask" }
  | { kind: "wait" };

export function runAfterGrant(
  inputSchema: { schema: Record<string, unknown> | null } | undefined,
): RunAfterGrant {
  if (!inputSchema) return { kind: "wait" };
  const form = inputForm(inputSchema.schema);
  const built = buildFormSchemaInput(form, formValuesFromInput(form, undefined));
  return built.errors.length === 0 ? { kind: "start", input: built.input } : { kind: "ask" };
}
