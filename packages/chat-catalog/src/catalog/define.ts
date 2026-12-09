import { z } from "zod";
import { CheckRuleSchema, componentCommonShape } from "../protocol/schema.ts";

export const WeightSchema = z.number().optional();
export const ChecksSchema = z.array(CheckRuleSchema).optional();

export interface ComponentDefinition<Name extends string = string> {
  readonly name: Name;
  readonly description: string;
  readonly schema: z.ZodType;
  readonly props: z.ZodObject;
}

export function defineComponent<Name extends string, Shape extends z.ZodRawShape>(
  name: Name,
  description: string,
  shape: Shape,
) {
  const props = z.strictObject(shape);
  const schema = z.strictObject({
    ...componentCommonShape,
    component: z.literal(name),
    ...shape,
    weight: WeightSchema,
  });
  return { name, description, schema, props } satisfies ComponentDefinition<Name>;
}

export interface FunctionDefinition {
  readonly name: string;
  readonly description: string;
  readonly returnType: "string" | "number" | "boolean" | "validationResult" | "void" | "any";
  readonly args: z.ZodObject;
}

export interface CatalogDefinition {
  readonly catalogId: string;
  readonly title: string;
  readonly components: readonly ComponentDefinition[];
  readonly functions: readonly FunctionDefinition[];
}
