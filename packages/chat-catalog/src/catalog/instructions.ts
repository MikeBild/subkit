import { z } from "zod";
import { CARD_FALLBACK } from "../cards/fallback.ts";
import { CARD_ACTIONS, CardSchema } from "../cards/kinds.ts";
import { A2UI_VERSION, BASIC_CATALOG_ID } from "../protocol/schema.ts";
import { BASIC_COMPONENTS } from "./basic.ts";
import type { CatalogDefinition, ComponentDefinition } from "./define.ts";
import { SUBKIT_CATALOG, SUBKIT_CATALOG_ID, SUBKIT_COMPONENTS } from "./subkit.ts";

type JsonSchemaObject = Record<string, unknown>;

const jsonSchema = (schema: z.ZodType): JsonSchemaObject =>
  z.toJSONSchema(schema, { unrepresentable: "any", io: "input" });

function propsLine(definition: ComponentDefinition): string {
  const shape = definition.props.shape;
  const keys = Object.keys(shape).map((key) =>
    shape[key]?.safeParse(undefined).success ? `${key}?` : key,
  );
  return `- \`${definition.name}\` (${keys.join(", ")}): ${definition.description}`;
}

export function catalogDefinition(catalog: CatalogDefinition = SUBKIT_CATALOG): JsonSchemaObject {
  return {
    $schema: "https://json-schema.org/draft/2020-12/schema",
    $id: catalog.catalogId,
    protocolVersion: A2UI_VERSION,
    catalogId: catalog.catalogId,
    title: catalog.title,
    instructions: catalogInstructions(),
    components: Object.fromEntries(
      catalog.components.map((definition) => [
        definition.name,
        { description: definition.description, ...jsonSchema(definition.props) },
      ]),
    ),
    functions: Object.fromEntries(
      catalog.functions.map((fn) => [
        fn.name,
        { description: fn.description, returnType: fn.returnType, args: jsonSchema(fn.args) },
      ]),
    ),
  };
}

export function catalogInstructions(): string {
  const kinds = CardSchema.options.map((option) => {
    const kind = option.shape.kind.value;
    const description = option.meta()?.description ?? "";
    const channels = Object.entries(CARD_FALLBACK[kind])
      .map(([channel, level]) => `${channel} ${level}`)
      .join(", ");
    return `- \`${kind}\`: ${description} Actions: ${CARD_ACTIONS[kind].join(", ")}. Channels: ${channels}.`;
  });
  return [
    `# SubKit catalog \`${SUBKIT_CATALOG_ID}\` (A2UI ${A2UI_VERSION})`,
    "",
    "## When to use a card",
    "- Everything before the final run happens without asking: building, dry runs and saving drafts.",
    "- One confirmation per creation, at the final run: exactly one `final-run` card covers saving, turning on, the schedule and the first run.",
    "- Use a card for a decision, a form or a result with structure. Answer in plain text otherwise.",
    "- Every card has a way out (`not_now` or `rephrase`). Never open a Modal for a confirmation.",
    '- A typed "yes" confirms only the one open card. With no open card it is not a confirmation.',
    "- A new question supersedes the open card: set `/state` to `superseded`.",
    "",
    "## Card kinds",
    ...kinds,
    "",
    "## Surfaces",
    "- One surface per card; `surfaceId` is the card id. Card state lives at `/state` (open, fulfilled, superseded, expired, cancelled). Only `open` accepts actions.",
    "- Render at once with placeholders, then fill data with `updateDataModel` while the turn runs. Live steps update `/steps/<i>/status` and `/steps/<i>/ms`.",
    "- Inputs bind to `/inputs/<id>`. Actions carry only resolved bindings in `context`.",
    "- Use `@checks` with `required`, `regex`, `email`, `numeric` and `length` so errors show before sending.",
    "- Format with `formatDate`, `formatNumber`, `formatCurrency` and `pluralize`; never pre-format numbers in text.",
    "- No free HTML. Only the components below. Invalid messages come back as `error`; fix them in the same turn.",
    "",
    "## Results and vault",
    "- Show workflow or agent output with `ResultView`. Bind `result` to a data-model path the engine fills with `{ mime, name, data | sheets | file }`. Declare `mime` when you know it.",
    "- Never inline large data, never write HTML for a result and never paste file bytes; binary output (PDF, XLSX, images, audio, video) travels as a `file` reference.",
    "- Show vault entries with `VaultItemView` and public metadata only (brand, last 4 digits, expiry, provider, scopes, subject). Never put a password, card number, IBAN, key or token into any component, text or action; revealing happens only in the app through its permission flow, like `secret-once`.",
    "",
    "## Figures, charts and diagrams",
    "Pick the form by the job of the data, not by taste:",
    "- One number now, maybe with a trend: `StatTile`. A few headline numbers: `StatRow` (at most 6). Never a one-bar chart.",
    "- One value against a limit or a goal: `Meter` (quota or progress); several: `MeterList`. Never a gauge or a two-part pie.",
    "- A trend inside a sentence or a row: `Sparkline`.",
    "- Compare amounts: `Chart` type `bar` (`horizontal` for long or many names, `stacked` for parts of a total). Change over time: `line`, or `area` for one series; set `dates` when categories are ISO dates.",
    "- Bars and a line together: `combo`, always on one shared axis and one unit. There is no second y-axis; for two units use two charts.",
    "- Part of a whole: a ranked `bar` first; `pie` or `donut` only for up to 6 parts read at a glance.",
    "- Two measures per item: `scatter` (at most 3 series). Spread of raw values: `histogram`. Values per day: `calendar`. Values per weekday × hour or any grid: `heatmap`. Ordered drop-off: `funnel` (2 to 5 stages).",
    "- Series colours follow the series order; at most 6 series. Fold the tail into one series called Other instead of adding more.",
    "- Values are raw numbers. Say how they read with `unit` and `format` (`number`, `currency` with an ISO code, `percent` where 42 means 42 %, `duration` in milliseconds); the renderer formats them for the person's locale.",
    "- Things and steps get their icon: `KindIcon` for a system or app area, `RoleIcon` for a step role, `StatusBadge` for a status from the one vocabulary (one status per region).",
    "- A linear workflow: `FlowDiagram`. Any other boxes and arrows (dependencies, structures, state machines with cycles): `Graph`, at most 40 nodes and 80 edges with unique ids.",
    "- Things that happened: `Timeline` with `events`. Runs, schedules or plans with a start and an end: `Timeline` with `spans` in lanes.",
    "- A small report: `Dashboard` with up to 12 tiles (stats, meters, sparkline, chart, table, graph, timeline, flow, text). In a `result` card, put it under `report`.",
    "- Mermaid in Markdown is not rendered in SubKit chats; draw diagrams with `Graph` or `FlowDiagram`.",
    "- Channels: Slack gets native charts, fields and tables; Google Chat and Telegram get text tables and lines. Every figure also has a table view on the web.",
    "",
    `## SubKit components`,
    ...SUBKIT_COMPONENTS.map(propsLine),
    "",
    `## Basic components (\`${BASIC_CATALOG_ID}\`)`,
    ...BASIC_COMPONENTS.map(propsLine),
    "",
  ].join("\n");
}
