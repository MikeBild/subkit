import { z } from "zod";
import type { JsonValue } from "./json-pointer.ts";

export const A2UI_VERSION = "1.0";
export const BASIC_CATALOG_ID = "https://a2ui.org/specification/v1_0/catalogs/basic/catalog.json";

const IDENTIFIER = /^[\p{XID_Start}_][\p{XID_Continue}]*$/u;
const SINGLE_AT = /^@([^@]|$)/;

export const JsonSchema: z.ZodType<JsonValue> = z.json();

export const ExtensionsSchema = z.record(z.string().regex(IDENTIFIER), JsonSchema);
export const MetadataSchema = z.strictObject({ extensions: ExtensionsSchema.optional() });

export const DataBindingSchema = z.strictObject({ "@path": z.string() });
export type DataBinding = z.infer<typeof DataBindingSchema>;

export type FunctionCall = {
  "@call": string;
  catalogId?: string | undefined;
  args?: Record<string, DynamicValue> | undefined;
};
export type DynamicValue =
  | string
  | number
  | boolean
  | DynamicValue[]
  | DataBinding
  | FunctionCall
  | { [key: string]: DynamicValue };

export const FunctionCallSchema: z.ZodType<FunctionCall> = z.lazy(() =>
  z.strictObject({
    "@call": z.string().min(1),
    catalogId: z.string().optional(),
    args: z.record(z.string(), DynamicValueSchema).optional(),
  }),
);

const PlainObjectSchema: z.ZodType<{ [key: string]: DynamicValue }> = z.lazy(() =>
  z
    .record(z.string(), DynamicValueSchema)
    .refine((value) => !Object.keys(value).some((key) => SINGLE_AT.test(key)), {
      message: "keys starting with a single @ are reserved",
    }),
);

export const DynamicValueSchema: z.ZodType<DynamicValue> = z.lazy(() =>
  z.union([
    z.string(),
    z.number(),
    z.boolean(),
    z.array(DynamicValueSchema),
    DataBindingSchema,
    FunctionCallSchema,
    PlainObjectSchema,
  ]),
);

export const DynamicStringSchema = z.union([z.string(), DataBindingSchema, FunctionCallSchema]);
export const DynamicNumberSchema = z.union([z.number(), DataBindingSchema, FunctionCallSchema]);
export const DynamicBooleanSchema = z.union([z.boolean(), DataBindingSchema, FunctionCallSchema]);
export const DynamicStringListSchema = z.union([
  z.array(z.string()),
  DataBindingSchema,
  FunctionCallSchema,
]);
export type DynamicString = z.infer<typeof DynamicStringSchema>;
export type DynamicNumber = z.infer<typeof DynamicNumberSchema>;
export type DynamicBoolean = z.infer<typeof DynamicBooleanSchema>;
export type DynamicStringList = z.infer<typeof DynamicStringListSchema>;

export const ChildListSchema = z.union([
  z.array(z.string()),
  z.strictObject({ componentId: z.string(), path: z.string() }),
]);
export type ChildList = z.infer<typeof ChildListSchema>;

export const CheckRuleSchema = z.strictObject({
  condition: z.union([DataBindingSchema, FunctionCallSchema]),
  message: z.string().optional(),
});
export type CheckRule = z.infer<typeof CheckRuleSchema>;

export const EventActionSchema = z.strictObject({
  event: z.strictObject({
    name: z.string().min(1),
    userMessage: DynamicStringSchema.optional(),
    context: z.record(z.string(), DynamicValueSchema).optional(),
  }),
});
export const ActionSchema = z.union([
  EventActionSchema,
  z.strictObject({ functionCall: FunctionCallSchema }),
]);
export type Action = z.infer<typeof ActionSchema>;

export const AccessibilitySchema = z.strictObject({
  label: DynamicStringSchema.optional(),
  description: DynamicStringSchema.optional(),
  live: z.enum(["off", "polite", "assertive"]).optional(),
  hidden: DynamicBooleanSchema.optional(),
});

export const componentCommonShape = {
  id: z.string().min(1),
  "@catalogId": z.string().optional(),
  "@accessibility": AccessibilitySchema.optional(),
  "@metadata": MetadataSchema.optional(),
};

export const ComponentEnvelopeSchema = z.looseObject({
  ...componentCommonShape,
  component: z
    .string()
    .min(1)
    .refine((name) => name !== "Surface", { message: "Surface is reserved" }),
});
export type ComponentEnvelope = z.infer<typeof ComponentEnvelopeSchema>;

const ComponentsListSchema = z.array(ComponentEnvelopeSchema).min(1);

export const CreateSurfaceSchema = z.strictObject({
  version: z.literal(A2UI_VERSION),
  createSurface: z.strictObject({
    surfaceId: z.string().min(1),
    catalogId: z.string().optional(),
    sendDataModel: z.boolean().optional(),
    components: ComponentsListSchema.optional(),
    dataModel: z.record(z.string(), JsonSchema).optional(),
    metadata: MetadataSchema.optional(),
  }),
});

export const UpdateComponentsSchema = z.strictObject({
  version: z.literal(A2UI_VERSION),
  updateComponents: z.strictObject({
    surfaceId: z.string().min(1),
    components: ComponentsListSchema,
  }),
});

export const UpdateDataModelSchema = z.strictObject({
  version: z.literal(A2UI_VERSION),
  updateDataModel: z.strictObject({
    surfaceId: z.string().min(1),
    path: z.string().optional(),
    value: JsonSchema,
  }),
});

export const DeleteSurfaceSchema = z.strictObject({
  version: z.literal(A2UI_VERSION),
  deleteSurface: z.strictObject({ surfaceId: z.string().min(1) }),
});

export const CallRendererFunctionSchema = z.strictObject({
  version: z.literal(A2UI_VERSION),
  callRendererFunction: z.strictObject({
    surfaceId: z.string().optional(),
    functionCallId: z.string().min(1),
    callFunction: z.strictObject({
      "@call": z.string().min(1),
      catalogId: z.string().min(1),
      args: z.record(z.string(), DynamicValueSchema).optional(),
    }),
  }),
});

const FunctionErrorSchema = z.strictObject({ code: z.string(), message: z.string() });

export const FunctionResponseSchema = z
  .strictObject({
    functionCallId: z.string().min(1),
    value: JsonSchema.optional(),
    error: FunctionErrorSchema.optional(),
  })
  .refine((response) => "value" in response !== "error" in response, {
    message: "exactly one of value or error is required",
  });
export type FunctionResponse = z.infer<typeof FunctionResponseSchema>;

export const AgentFunctionResponseSchema = z.strictObject({
  version: z.literal(A2UI_VERSION),
  agentFunctionResponse: FunctionResponseSchema,
});

export const AgentMessageSchema = z.union([
  CreateSurfaceSchema,
  UpdateComponentsSchema,
  UpdateDataModelSchema,
  DeleteSurfaceSchema,
  CallRendererFunctionSchema,
  AgentFunctionResponseSchema,
]);
export type AgentMessage = z.infer<typeof AgentMessageSchema>;
export type CreateSurfaceMessage = z.infer<typeof CreateSurfaceSchema>;
export type UpdateComponentsMessage = z.infer<typeof UpdateComponentsSchema>;
export type UpdateDataModelMessage = z.infer<typeof UpdateDataModelSchema>;

export const ActionMessageSchema = z.strictObject({
  version: z.literal(A2UI_VERSION),
  action: z.strictObject({
    name: z.string().min(1),
    userMessage: z.string().optional(),
    surfaceId: z.string().min(1),
    sourceComponentId: z.string().min(1),
    timestamp: z.iso.datetime({ offset: true }),
    context: z.record(z.string(), JsonSchema),
    metadata: MetadataSchema.optional(),
  }),
});
export type ActionMessage = z.infer<typeof ActionMessageSchema>;

export const VALIDATION_CODES = [
  "VALIDATION_FAILED",
  "UNALLOWED_PARENT",
  "UNALLOWED_CHILD",
] as const;
export type ValidationCode = (typeof VALIDATION_CODES)[number];
const isValidationCode = (code: string): code is ValidationCode =>
  (VALIDATION_CODES as readonly string[]).includes(code);

const ValidationErrorSchema = z.strictObject({
  code: z.enum(VALIDATION_CODES),
  surfaceId: z.string().min(1),
  path: z.string(),
  message: z.string(),
});

const GenericErrorSchema = z
  .looseObject({
    code: z.string().refine((code) => !isValidationCode(code)),
    message: z.string(),
    surfaceId: z.string().optional(),
    functionCallId: z.string().optional(),
  })
  .refine((error) => (error.surfaceId === undefined) !== (error.functionCallId === undefined), {
    message: "exactly one of surfaceId or functionCallId is required",
  });

export const RendererErrorSchema = z.union([ValidationErrorSchema, GenericErrorSchema]);
export type RendererError = z.infer<typeof RendererErrorSchema>;

export const RendererErrorMessageSchema = z.strictObject({
  version: z.literal(A2UI_VERSION),
  error: RendererErrorSchema,
});

export const CallAgentFunctionSchema = z.strictObject({
  version: z.literal(A2UI_VERSION),
  callAgentFunction: z.strictObject({
    surfaceId: z.string().min(1),
    functionCallId: z.string().min(1),
    callFunction: FunctionCallSchema,
  }),
});

export const RendererFunctionResponseSchema = z.strictObject({
  version: z.literal(A2UI_VERSION),
  rendererFunctionResponse: FunctionResponseSchema,
});

export const RendererMessageSchema = z.union([
  ActionMessageSchema,
  CallAgentFunctionSchema,
  RendererFunctionResponseSchema,
  RendererErrorMessageSchema,
]);
export type RendererMessage = z.infer<typeof RendererMessageSchema>;

export const RendererCapabilitiesSchema = z.strictObject({
  "1.0": z.looseObject({
    supportedCatalogIds: z.array(z.string()),
    inlineCatalogs: z.array(z.record(z.string(), JsonSchema)).optional(),
  }),
});
export type RendererCapabilities = z.infer<typeof RendererCapabilitiesSchema>;

export const AgentCapabilitiesSchema = z.strictObject({
  "1.0": z.looseObject({
    supportedCatalogIds: z.array(z.string()).optional(),
    acceptsInlineCatalogs: z.boolean().optional(),
  }),
});

export const RendererDataModelSchema = z.strictObject({
  version: z.literal(A2UI_VERSION),
  surfaces: z.record(z.string(), z.record(z.string(), JsonSchema)),
});
