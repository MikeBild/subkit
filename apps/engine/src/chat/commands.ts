import type { DigestLocale } from "@shared/i18n/digest-words.ts";
import type { ResolvedPrincipal } from "../auth/index.ts";
import type { Db } from "../db/index.ts";
import { buildOperatorHealthSummary } from "../operator/index.ts";
import type { CommandStyle } from "./i18n/channel-notices.ts";
import type { ChatCommand, InboundChatPlatform } from "./types.ts";

const LEADING_MENTION = /^<@[A-Za-z0-9]+>\s*/;

function verbOf(word: string | undefined): string | undefined {
  return word?.replace(/^\//, "").replace(/@\S+$/, "").toLowerCase();
}

function runArgs(parts: readonly string[]): Record<string, string> {
  const args: Record<string, string> = {};
  for (const part of parts) {
    const at = part.indexOf("=");
    if (at > 0) args[part.slice(0, at)] = part.slice(at + 1);
  }
  return args;
}

const BARE_VERBS = new Set(["new", "reset", "help", "status"]);

export function parseChatCommand(text: string): ChatCommand | null {
  const parts = text.trim().replace(LEADING_MENTION, "").split(/\s+/).filter(Boolean);
  const slashed = parts[0]?.startsWith("/") ?? false;
  const prefixed = verbOf(parts[0]) === "subkit" && (slashed || parts[0] === "subkit");
  if (prefixed) parts.shift();
  if (!slashed && !prefixed) {
    const only = parts.length === 1 ? parts[0] : undefined;
    return only && BARE_VERBS.has(only) ? commandOf(only, []) : null;
  }
  const verb = verbOf(parts.shift());
  return verb ? commandOf(verb, parts) : null;
}

function commandOf(verb: string, parts: readonly string[]): ChatCommand | null {
  const rest = parts.join(" ").trim();
  switch (verb) {
    case "new":
    case "reset":
      return { verb: "new" };
    case "chat":
      return { verb: "chat", prompt: rest };
    case "run":
      return { verb: "run", workflow: parts[0] ?? "", args: runArgs(parts.slice(1)) };
    case "help":
      return { verb: "help" };
    case "status":
      return { verb: "status" };
    case "support":
      return { verb: "support", problem: rest };
    default:
      return null;
  }
}

export function commandStyle(platform: InboundChatPlatform): CommandStyle {
  return platform === "slack" ? "subkit" : "bare";
}

export function runPrompt(command: Extract<ChatCommand, { verb: "run" }>): string {
  const args = Object.entries(command.args)
    .map(([key, value]) => `${key}=${value}`)
    .join(" ");
  return `run ${command.workflow}${args ? ` with ${args}` : ""}`;
}

export function supportPrompt(problem: string): string {
  return `Prepare a support request with report_problem. The problem: ${problem}`;
}

export async function statusSummary(
  db: Db,
  principal: ResolvedPrincipal,
  moreLine: (more: number) => string,
  locale: DigestLocale,
): Promise<string> {
  const { text } = await buildOperatorHealthSummary(db, principal, moreLine, locale);
  return text;
}
