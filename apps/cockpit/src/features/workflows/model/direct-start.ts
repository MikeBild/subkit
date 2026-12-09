import { buildFormSchemaInput, formValuesFromInput } from "@/lib/schema-form";
import { inputForm } from "@/lib/workflow-inputs";

export type DirectStart =
  | { kind: "wait" }
  | { kind: "start"; input: ReturnType<typeof buildFormSchemaInput>["input"] }
  | { kind: "ask" };

export function directStart(
  schema: { schema: Record<string, unknown> | null } | undefined,
): DirectStart {
  if (!schema) return { kind: "wait" };
  const form = inputForm(schema.schema);
  const built = buildFormSchemaInput(form, formValuesFromInput(form, undefined));
  return built.errors.length === 0 ? { kind: "start", input: built.input } : { kind: "ask" };
}
