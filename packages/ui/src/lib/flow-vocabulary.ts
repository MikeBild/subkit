import {
  AlertTriangle,
  Bell,
  Bookmark,
  BookOpen,
  Bot,
  Brush,
  Calendar,
  ChartColumn,
  Check,
  ClipboardList,
  Clock,
  Code,
  Coins,
  FileText,
  Filter,
  Folder,
  GitBranch,
  Globe,
  HelpCircle,
  Image,
  Inbox,
  KeyRound,
  Laptop,
  LifeBuoy,
  ListChecks,
  Lock,
  type LucideIcon,
  Mail,
  MessageSquare,
  Package,
  Plug,
  ScrollText,
  Send,
  Settings,
  Shield,
  ShieldCheck,
  Shuffle,
  Smartphone,
  Sparkles,
  Table,
  User,
  Users,
  Vault,
  Waypoints,
  Zap,
} from "lucide-react";
import { flowTermsDe } from "../i18n/flow-terms";

export const STEP_ROLES = ["trigger", "read", "compute", "write", "agent"] as const;
export type StepRole = (typeof STEP_ROLES)[number];

export const FLOW_TOKENS = [...STEP_ROLES, "danger"] as const;
export type FlowToken = (typeof FLOW_TOKENS)[number];

export const ENTITY_KINDS = [
  "schedule",
  "event",
  "form",
  "github",
  "mail",
  "drive",
  "ai",
  "filter",
  "check",
  "inbox",
  "chart",
  "chat",
  "crm",
  "helpdesk",
  "calendar",
  "doc",
  "transform",
  "library",
  "web",
  "approval",
  "question",
  "error",
  "result",
  "collected",
  "agent",
  "image",
  "table",
  "key",
  "bell",
  "laptop",
  "phone",
  "package",
  "user",
  "plug",
  "lock",
  "coin",
  "code",
  "send",
  "brush",
  "process",
  "task",
  "vault",
  "audit",
  "settings",
  "shield",
] as const;
export type EntityKind = (typeof ENTITY_KINDS)[number];

export const ENTITY_ICON = {
  schedule: Clock,
  event: Zap,
  form: ClipboardList,
  github: GitBranch,
  mail: Mail,
  drive: Folder,
  ai: Sparkles,
  filter: Filter,
  check: Check,
  inbox: Inbox,
  chart: ChartColumn,
  chat: MessageSquare,
  crm: Users,
  helpdesk: LifeBuoy,
  calendar: Calendar,
  doc: FileText,
  transform: Shuffle,
  library: BookOpen,
  web: Globe,
  approval: ShieldCheck,
  question: HelpCircle,
  error: AlertTriangle,
  result: ChartColumn,
  collected: Bookmark,
  agent: Bot,
  image: Image,
  table: Table,
  key: KeyRound,
  bell: Bell,
  laptop: Laptop,
  phone: Smartphone,
  package: Package,
  user: User,
  plug: Plug,
  lock: Lock,
  coin: Coins,
  code: Code,
  send: Send,
  brush: Brush,
  process: Waypoints,
  task: ListChecks,
  vault: Vault,
  audit: ScrollText,
  settings: Settings,
  shield: Shield,
} as const satisfies Record<EntityKind, LucideIcon>;

export const ENTITY_TOKEN = {
  schedule: "trigger",
  event: "trigger",
  form: "trigger",
  github: "read",
  mail: "write",
  drive: "write",
  ai: "compute",
  filter: "compute",
  check: "compute",
  inbox: "write",
  chart: "read",
  chat: "read",
  crm: "read",
  helpdesk: "read",
  calendar: "read",
  doc: "read",
  transform: "compute",
  library: "read",
  web: "read",
  approval: "compute",
  question: "agent",
  error: "danger",
  result: "write",
  collected: "read",
  agent: "agent",
  image: "read",
  table: "read",
  key: "trigger",
  bell: "trigger",
  laptop: "read",
  phone: "read",
  package: "read",
  user: "read",
  plug: "read",
  lock: "trigger",
  coin: "write",
  code: "compute",
  send: "write",
  brush: "read",
  process: "compute",
  task: "agent",
  vault: "trigger",
  audit: "read",
  settings: "read",
  shield: "compute",
} as const satisfies Record<EntityKind, FlowToken>;

export const ROLE_ICON = {
  trigger: Zap,
  read: FileText,
  compute: Sparkles,
  write: Send,
  agent: Bot,
} as const satisfies Record<StepRole, LucideIcon>;

export const ROLE_KIND = {
  trigger: "event",
  read: "doc",
  compute: "ai",
  write: "send",
  agent: "agent",
} as const satisfies Record<StepRole, EntityKind>;

export const TOKEN_CLASS = {
  trigger: "border-role-trigger-line bg-role-trigger text-role-trigger-ink",
  read: "border-role-read-line bg-role-read text-role-read-ink",
  compute: "border-role-compute-line bg-role-compute text-role-compute-ink",
  write: "border-role-write-line bg-role-write text-role-write-ink",
  agent: "border-role-agent-line bg-role-agent text-role-agent-ink",
  danger: "border-destructive/40 bg-destructive/10 text-destructive-ink",
} as const satisfies Record<FlowToken, string>;

export type EntityRule = readonly [RegExp, EntityKind];

const terms = (extra: readonly string[], source: string) =>
  new RegExp([...extra, source].join("|"), "i");

const SCHEDULE = terms(
  flowTermsDe.schedule,
  String.raw`montags|dienstags|mittwochs|donnerstags|freitags|samstags|sonntags|werktags|monatlich|am \d+\.|\b\d{1,2}:\d{2}\b|daily|weekly|monthly|hourly|every (day|week|month|monday|tuesday|wednesday|thursday|friday|saturday|sunday)|\bcron\b`,
);
const FORM = /formular|\bform\b/i;

export const DEFAULT_ENTITY_RULES: readonly EntityRule[] = [
  [/github|\bgit\b|commit|pull request|repo/i, "github"],
  [/e-mail|mail|postfach/i, "mail"],
  [/drive|ordner|folder/i, "drive"],
  [/notion|wiki|handbuch|handbook|\.pdf|dokument|document|\bdoc\b/i, "doc"],
  [/analytics|search console|statisti|report|bericht/i, "chart"],
  [/slack|telegram|teams|google chat|\bchat\b|nachricht|message/i, "chat"],
  [/hubspot|salesforce|\bcrm\b|kontakte|contacts|lead/i, "crm"],
  [/helpdesk|ticket|zendesk|support/i, "helpdesk"],
  [/kalender|calendar|termin|meeting/i, "calendar"],
  [/paypal|zahlung|payment|rechnung|invoice|budget|kosten|cost|\$|€/i, "coin"],
  [terms(flowTermsDe.laptop, "macbook|desktop|laptop|computer"), "laptop"],
  [/iphone|android|handy|phone|mobil/i, "phone"],
  [/\.png|\.svg|\.jpe?g|bild|image|foto|photo/i, "image"],
  [/\.csv|\.xlsx?|tabelle|table|sheet/i, "table"],
  [/passkey|anmeldung|sign-in|login|sso|zugriff|access/i, "lock"],
  [terms(flowTermsDe.key, String.raw`api key|\bkey\b|\bcli\b|token|deploy`), "key"],
  [/paket|package|bundle|-basics/i, "package"],
  [/adresse|person|\(du\)|\(you\)|@beispiel|@example|profil|profile/i, "user"],
  [/eingang|inbox/i, "inbox"],
  [/umwandeln|transform|convert|mapping/i, "transform"],
  [/bibliothek|library|wissen|knowledge/i, "library"],
  [/filter/i, "filter"],
  [terms(flowTermsDe.check, "check|validier|verify"), "check"],
  [/agent/i, "agent"],
  [/anthropic|openai|claude|chatgpt|gemini|modell|model|\bki\b|\bai\b|ki-|llm/i, "ai"],
  [/regel|rule|benachricht|notification|zusammenfassung|digest/i, "bell"],
  [/erkennen|zusammenfassen|schreiben|entwurf|draft|summar|classif/i, "ai"],
  [/cursor|mcp|\bapi\b|code|script|webhook/i, "code"],
  [
    /\.com|\.de|\.dev|\.io|\.org|wettbewerber|competitor|websuche|web search|\bweb\b|website|url/i,
    "web",
  ],
  [/notiz|note|merk|clip/i, "collected"],
];

export function triggerKindOf(text: string): EntityKind {
  if (SCHEDULE.test(text)) return "schedule";
  if (FORM.test(text)) return "form";
  return "event";
}

export function entityKindOf(
  label: string,
  rules: readonly EntityRule[] = DEFAULT_ENTITY_RULES,
): EntityKind | null {
  const text = label.trim();
  if (!text) return null;
  for (const [pattern, kind] of rules) if (pattern.test(text)) return kind;
  return null;
}

export function stepKindOf(
  role: StepRole,
  label: string,
  rules: readonly EntityRule[] = DEFAULT_ENTITY_RULES,
): EntityKind {
  if (role === "trigger") return triggerKindOf(label);
  if (role === "agent") return "agent";
  return entityKindOf(label, rules) ?? "ai";
}

export function roleAt(index: number, count: number, explicit?: StepRole): StepRole {
  if (explicit) return explicit;
  if (index === 0) return "trigger";
  if (index === count - 1) return "write";
  if (index === 1) return "read";
  return "compute";
}

export interface FlowStep {
  id?: string | undefined;
  label: string;
  detail?: string | undefined;
  role?: StepRole | undefined;
  kind?: EntityKind | undefined;
}

export interface ResolvedFlowStep {
  key: string;
  label: string;
  detail: string;
  role: StepRole;
  kind: EntityKind;
  text: string;
}

export function resolveFlow(
  steps: readonly FlowStep[],
  rules: readonly EntityRule[] = DEFAULT_ENTITY_RULES,
): ResolvedFlowStep[] {
  return steps.map((step, index) => {
    const role = roleAt(index, steps.length, step.role);
    const detail = step.detail ?? "";
    const kind = step.kind ?? stepKindOf(role, `${step.label} ${detail}`, rules);
    const text = role === "trigger" || !detail ? step.label : `${step.label}: ${detail}`;
    return { key: step.id ?? `${index}`, label: step.label, detail, role, kind, text };
  });
}

export function flowSummary(steps: readonly FlowStep[]): string {
  return resolveFlow(steps)
    .map((step) => step.label)
    .join(" → ");
}
