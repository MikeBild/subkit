import { z } from "zod";
import {
  ActionSchema,
  BASIC_CATALOG_ID,
  ChildListSchema,
  DataBindingSchema,
  DynamicBooleanSchema,
  DynamicNumberSchema,
  DynamicStringListSchema,
  DynamicStringSchema,
  DynamicValueSchema,
  FunctionCallSchema,
} from "../protocol/schema.ts";
import {
  type CatalogDefinition,
  ChecksSchema,
  defineComponent,
  type FunctionDefinition,
} from "./define.ts";

export const ICON_NAMES = [
  "accountCircle",
  "add",
  "arrowBack",
  "arrowForward",
  "attachFile",
  "calendarToday",
  "call",
  "camera",
  "check",
  "close",
  "delete",
  "download",
  "edit",
  "event",
  "error",
  "fastForward",
  "favorite",
  "favoriteOff",
  "folder",
  "help",
  "home",
  "info",
  "locationOn",
  "lock",
  "lockOpen",
  "mail",
  "menu",
  "moreVert",
  "moreHoriz",
  "notificationsOff",
  "notifications",
  "pause",
  "payment",
  "person",
  "phone",
  "photo",
  "play",
  "print",
  "refresh",
  "rewind",
  "search",
  "send",
  "settings",
  "share",
  "shoppingCart",
  "skipNext",
  "skipPrevious",
  "star",
  "starHalf",
  "starOff",
  "stop",
  "upload",
  "visibility",
  "visibilityOff",
  "volumeDown",
  "volumeMute",
  "volumeOff",
  "volumeUp",
  "warning",
] as const;
export type IconName = (typeof ICON_NAMES)[number];

const JUSTIFY = [
  "center",
  "end",
  "spaceAround",
  "spaceBetween",
  "spaceEvenly",
  "start",
  "stretch",
] as const;
const ALIGN = ["start", "center", "end", "stretch"] as const;

export const Text = defineComponent("Text", "Displays text with light Markdown.", {
  text: DynamicStringSchema,
  variant: z.enum(["caption", "body"]).optional(),
});
export const Image = defineComponent("Image", "Displays an image.", {
  url: DynamicStringSchema,
  description: DynamicStringSchema.optional(),
  fit: z.enum(["contain", "cover", "fill", "none", "scaleDown"]).optional(),
  variant: z
    .enum(["icon", "avatar", "smallFeature", "mediumFeature", "largeFeature", "header"])
    .optional(),
});
export const Icon = defineComponent("Icon", "Displays a named icon.", {
  name: z.union([
    z.enum(ICON_NAMES),
    z.strictObject({ svgPath: DynamicStringSchema }),
    DataBindingSchema,
  ]),
});
export const Video = defineComponent("Video", "Plays a video.", {
  url: DynamicStringSchema,
  posterUrl: DynamicStringSchema.optional(),
});
export const AudioPlayer = defineComponent("AudioPlayer", "Plays audio.", {
  url: DynamicStringSchema,
  description: DynamicStringSchema.optional(),
});
export const Row = defineComponent("Row", "Arranges children horizontally.", {
  children: ChildListSchema,
  justify: z.enum(JUSTIFY).optional(),
  align: z.enum(ALIGN).optional(),
});
export const Column = defineComponent("Column", "Arranges children vertically.", {
  children: ChildListSchema,
  justify: z.enum(JUSTIFY).optional(),
  align: z.enum(ALIGN).optional(),
});
export const List = defineComponent("List", "A list of children, static or from a template.", {
  children: ChildListSchema,
  direction: z.enum(["vertical", "horizontal"]).optional(),
  align: z.enum(ALIGN).optional(),
});
export const Card = defineComponent("Card", "A bordered container with exactly one child.", {
  child: z.string(),
});
export const Tabs = defineComponent("Tabs", "Tabbed panels.", {
  tabs: z.array(z.strictObject({ title: DynamicStringSchema, child: z.string() })).min(1),
});
export const Modal = defineComponent(
  "Modal",
  "Opens content from a trigger. Never for approvals.",
  {
    trigger: z.string(),
    content: z.string(),
  },
);
export const Divider = defineComponent("Divider", "A visual separator.", {
  axis: z.enum(["horizontal", "vertical"]).optional(),
});
export const Button = defineComponent("Button", "Triggers an action. Failed checks disable it.", {
  child: z.string(),
  variant: z.enum(["default", "primary", "borderless"]).optional(),
  action: ActionSchema,
  "@checks": ChecksSchema,
});
export const TextField = defineComponent("TextField", "A text input bound to the data model.", {
  label: DynamicStringSchema,
  value: DynamicStringSchema,
  placeholder: DynamicStringSchema.optional(),
  variant: z.enum(["longText", "number", "shortText", "obscured"]).optional(),
  "@checks": ChecksSchema,
});
export const CheckBox = defineComponent("CheckBox", "A checkbox bound to a boolean.", {
  label: DynamicStringSchema,
  value: DynamicBooleanSchema,
  "@checks": ChecksSchema,
});
export const ChoicePicker = defineComponent(
  "ChoicePicker",
  "Selects one or more options; value binds to a string array.",
  {
    label: DynamicStringSchema.optional(),
    variant: z.enum(["multipleSelection", "mutuallyExclusive"]).optional(),
    options: z.array(z.strictObject({ label: DynamicStringSchema, value: z.string() })),
    value: DynamicStringListSchema,
    displayStyle: z.enum(["checkbox", "chips"]).optional(),
    filterable: z.boolean().optional(),
    "@checks": ChecksSchema,
  },
);
export const Slider = defineComponent("Slider", "A numeric slider.", {
  label: DynamicStringSchema.optional(),
  min: z.number().optional(),
  max: z.number(),
  value: DynamicNumberSchema,
  steps: z.number().int().min(1).optional(),
  "@checks": ChecksSchema,
});
export const DateTimeInput = defineComponent("DateTimeInput", "A date and/or time input.", {
  value: DynamicStringSchema,
  enableDate: z.boolean().optional(),
  enableTime: z.boolean().optional(),
  min: DynamicStringSchema.optional(),
  max: DynamicStringSchema.optional(),
  label: DynamicStringSchema.optional(),
  "@checks": ChecksSchema,
});

export const BASIC_COMPONENTS = [
  Text,
  Image,
  Icon,
  Video,
  AudioPlayer,
  Row,
  Column,
  List,
  Card,
  Tabs,
  Modal,
  Divider,
  Button,
  TextField,
  CheckBox,
  ChoicePicker,
  Slider,
  DateTimeInput,
] as const;
export type BasicComponentName = (typeof BASIC_COMPONENTS)[number]["name"];

const value = { value: DynamicValueSchema };
const fn = (
  name: string,
  description: string,
  returnType: FunctionDefinition["returnType"],
  shape: z.ZodRawShape,
): FunctionDefinition => ({ name, description, returnType, args: z.strictObject(shape) });

export const BASIC_FUNCTIONS: readonly FunctionDefinition[] = [
  fn(
    "required",
    "Checks that the value is not null, undefined, or empty.",
    "validationResult",
    value,
  ),
  fn("regex", "Checks the value against an A2UI-dialect pattern.", "validationResult", {
    value: DynamicStringSchema,
    pattern: z.string(),
  }),
  fn("length", "Checks string length constraints.", "validationResult", {
    value: DynamicStringSchema,
    min: z.number().int().min(0).optional(),
    max: z.number().int().min(0).optional(),
  }),
  fn("numeric", "Checks numeric range constraints.", "validationResult", {
    value: DynamicNumberSchema,
    min: z.number().optional(),
    max: z.number().optional(),
  }),
  fn("email", "Checks that the value is a valid email address.", "validationResult", {
    value: DynamicStringSchema,
  }),
  fn(
    "formatString",
    "Interpolates data paths and function calls written as dollar-brace expressions.",
    "string",
    {
      value: DynamicStringSchema,
    },
  ),
  fn("formatNumber", "Formats a number for the user's locale.", "string", {
    value: DynamicNumberSchema,
    decimals: DynamicNumberSchema.optional(),
    grouping: DynamicBooleanSchema.optional(),
  }),
  fn("formatCurrency", "Formats an amount in an ISO 4217 currency.", "string", {
    value: DynamicNumberSchema,
    currency: DynamicStringSchema,
    decimals: DynamicNumberSchema.optional(),
    grouping: DynamicBooleanSchema.optional(),
  }),
  fn("formatDate", "Formats a date with a Unicode TR35 pattern.", "string", {
    value: DynamicValueSchema,
    format: DynamicStringSchema,
  }),
  fn("pluralize", "Picks a string by CLDR plural category; needs other.", "string", {
    value: DynamicNumberSchema,
    zero: DynamicStringSchema.optional(),
    one: DynamicStringSchema.optional(),
    two: DynamicStringSchema.optional(),
    few: DynamicStringSchema.optional(),
    many: DynamicStringSchema.optional(),
    other: DynamicStringSchema,
  }),
  fn("openUrl", "Opens a URL. Requires a user gesture.", "void", {
    url: z.union([z.string(), DataBindingSchema, FunctionCallSchema]),
  }),
  fn("and", "Logical AND.", "boolean", { values: z.array(DynamicBooleanSchema).min(2) }),
  fn("or", "Logical OR.", "boolean", { values: z.array(DynamicBooleanSchema).min(2) }),
  fn("not", "Logical NOT.", "boolean", { value: DynamicBooleanSchema }),
];

export const BASIC_CATALOG: CatalogDefinition = {
  catalogId: BASIC_CATALOG_ID,
  title: "A2UI basic catalog v1.0",
  components: BASIC_COMPONENTS,
  functions: BASIC_FUNCTIONS,
};
