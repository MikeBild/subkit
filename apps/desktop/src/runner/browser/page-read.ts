import { z } from "zod";
import { textOf } from "../../shared/local/browser-rules.ts";
import type { AgentBrowserResult } from "./agent-browser.ts";

export const SNAPSHOT_ARGS = { interactive: false, compact: true, includeUrls: true } as const;

export const PAGE_PROBE_SCRIPT = `JSON.stringify((() => {
  const navigation = performance.getEntriesByType("navigation")[0];
  const shown = (el) => {
    const box = el.getBoundingClientRect();
    return box.width > 20 && box.height > 20;
  };
  const length = document.body ? document.body.innerText.trim().length : 0;
  const walls = document.querySelectorAll(
    '#challenge-form, #challenge-stage, #captchacharacters, form[action*="captcha" i]',
  );
  const widgets = [...document.querySelectorAll(
    'iframe[src*="recaptcha/api2/anchor"], iframe[src*="recaptcha/enterprise/anchor"], iframe[src*="hcaptcha.com"], iframe[src*="challenges.cloudflare.com"]',
  )].filter((el) => shown(el) && !el.closest(".grecaptcha-badge"));
  const fields = [...document.querySelectorAll("input, textarea, select")].filter(
    (el) => !["hidden", "submit", "button", "checkbox"].includes(el.type) && shown(el),
  );
  return {
    ready: document.readyState,
    status: navigation && navigation.responseStatus ? navigation.responseStatus : 0,
    check: [...walls].some(shown) || (widgets.length > 0 && fields.length === 0 && length < 600),
    text: length,
  };
})())`;

const ProbeSchema = z.object({
  ready: z.enum(["loading", "interactive", "complete"]),
  status: z.number().int().min(0).max(999),
  check: z.boolean(),
  text: z.number().int().min(0),
});
export type PageProbe = z.infer<typeof ProbeSchema>;

export function pageProbe(data: unknown): PageProbe | null {
  const raw = textOf(data, ["result", "value"]);
  if (raw === null) return null;
  try {
    const parsed = ProbeSchema.safeParse(JSON.parse(raw));
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}

export type PageBlock = "captcha" | "rate_limited" | "access_denied";

const SHORT_PAGE_CHARS = 1500;

export function pageBlock(probe: PageProbe | null): PageBlock | null {
  if (probe === null) return null;
  if (probe.status === 429) return "rate_limited";
  if (probe.text > SHORT_PAGE_CHARS) return null;
  if (probe.check) return "captcha";
  return probe.status === 403 || probe.status === 503 ? "access_denied" : null;
}

export function snapshotText(snapshot: unknown): string {
  return textOf(snapshot, ["snapshot"]) ?? "";
}

export const SETTLE_STEP_MS = 250;
const SETTLE_TRIES = 16;

export interface SettledPage {
  readonly snapshot: unknown;
  readonly probe: PageProbe | null;
}

export interface SettleOptions {
  readonly before: string | null;
  readonly unchanged_tries: number;
  probe(): Promise<PageProbe | null>;
  snapshot(): Promise<unknown>;
  pause(ms: number): Promise<void>;
}

export async function settledPage(options: SettleOptions): Promise<SettledPage | null> {
  let last: SettledPage | null = null;
  let text: string | null = null;
  for (let tries = 1; tries <= SETTLE_TRIES; tries += 1) {
    await options.pause(SETTLE_STEP_MS);
    const probe = await options.probe();
    const snapshot = await options.snapshot();
    if (snapshot === null) continue;
    const now = snapshotText(snapshot);
    const quiet = now.length > 0 && now === text && probe?.ready !== "loading";
    last = { snapshot, probe };
    text = now;
    if (quiet && (now !== options.before || tries >= options.unchanged_tries)) break;
  }
  return last;
}

export function tabIds(data: unknown): ReadonlySet<string> | null {
  const parsed = z
    .object({ tabs: z.array(z.object({ tabId: z.string() }).loose()) })
    .loose()
    .safeParse(data);
  return parsed.success ? new Set(parsed.data.tabs.map((tab) => tab.tabId)) : null;
}

export function openedTab(
  before: ReadonlySet<string> | null,
  after: ReadonlySet<string> | null,
): boolean {
  return before !== null && after !== null && [...after].some((id) => !before.has(id));
}

interface Explained {
  readonly code: string;
  readonly detail: string;
}

const EXPLAINED: readonly (readonly [RegExp, Explained])[] = [
  [
    /unknown ref|stale ref|no longer (?:attached|exists)/i,
    { code: "element_gone", detail: "This element is no longer on the page." },
  ],
  [
    /element not found|no element|did not match/i,
    { code: "element_missing", detail: "This element was not found on the page." },
  ],
  [
    /intercept|covered|obscured/i,
    { code: "element_covered", detail: "Another element, such as a dialog, covers this one." },
  ],
  [
    /not visible|hidden|outside (?:of )?the viewport/i,
    { code: "element_hidden", detail: "This element is not visible on the page." },
  ],
  [
    /disabled|not enabled/i,
    { code: "element_disabled", detail: "This element cannot be used right now." },
  ],
  [
    /ERR_(?:NAME_NOT_RESOLVED|CONNECTION|ADDRESS|INTERNET|TIMED_OUT)/,
    { code: "site_unreachable", detail: "The website did not answer." },
  ],
  [
    /ERR_(?:CERT|SSL)/,
    { code: "site_insecure", detail: "The website has no valid security certificate." },
  ],
  [/time(?:d )?out/i, { code: "browser_timeout", detail: "The page took too long to answer." }],
];

const CODE_DETAIL: Readonly<Record<string, string>> = {
  browser_timeout: "The page took too long to answer.",
  outcome_unknown: "The browser did not say whether the step ran. Read the page before going on.",
  page_changed:
    "The page changed since it was last read. Nothing was done. Take a snapshot and use its references.",
  browser_missing: "The SubKit browser did not start.",
  browser_unreadable: "The SubKit browser gave no answer.",
  browser_version: "The SubKit browser does not match this version of SubKit Desktop.",
  too_large: "The page is too large to read.",
};

export function explainFailure(result: Extract<AgentBrowserResult, { ok: false }>): Explained {
  const known = CODE_DETAIL[result.code];
  if (known !== undefined) return { code: result.code, detail: known };
  const found = EXPLAINED.find(([pattern]) => pattern.test(`${result.code} ${result.error}`));
  return found?.[1] ?? { code: result.code, detail: "The browser action failed." };
}
