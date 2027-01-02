import { join } from "node:path";
import type { DeviceSubBoundary } from "@shared/device/boundary.ts";
import {
  BrowserDownloadArgsSchema,
  type BrowserExtractArgs,
  BrowserExtractArgsSchema,
  type BrowserFillArgs,
  BrowserFillArgsSchema,
  BrowserOpenArgsSchema,
  BrowserPageArgsSchema,
  BrowserPayArgsSchema,
  type BrowserPressArgs,
  BrowserPressArgsSchema,
  BrowserSignInArgsSchema,
  type BrowserStep,
  type BrowserWaitArgs,
  BrowserWaitArgsSchema,
  browserPlaceOf,
} from "@shared/device/browser.ts";
import type {
  DeviceCommand,
  DeviceCommandKind,
  DeviceEvidence,
  DeviceRefusal,
  DeviceResult,
} from "@shared/device/protocol.ts";
import { isCredentialField } from "@shared/local-policy/commit-classifier.ts";
import {
  CLOSED_RULES,
  downloadAllowed,
  type ProxySiteRules,
  requestTarget,
  targetAllowed,
} from "@shared/local-policy/proxy-decision.ts";
import type { z } from "zod";
import {
  type BrowserAllowances,
  FIELD_SCAN_SCRIPT,
  type PageState,
  pageState,
  parseFieldScan,
  sha256Hex,
  siteRulesFor,
  stateVersion,
  textOf,
} from "../../shared/local/browser-rules.ts";
import { type BrowserLayout, DEFAULT_PARTITION } from "../../shared/local/browser-runtime.ts";
import type { DownloadWrite } from "../../shared/local/download-write.ts";
import type { DeviceAdapter } from "../adapter.ts";
import type { AgentBrowserClient, AgentBrowserResult } from "./agent-browser.ts";
import type { LiveImage } from "./live-capture.ts";
import {
  explainFailure,
  openedTab,
  PAGE_PROBE_SCRIPT,
  pageBlock,
  pageProbe,
  SNAPSHOT_ARGS,
  settledPage,
  snapshotText,
  tabIds,
} from "./page-read.ts";
import { PngError, redactPng } from "./png-redact.ts";
import {
  FIELD_VALUES_SCRIPT,
  type FieldValue,
  fieldValues,
  hideEverywhere,
  type PrivateValues,
  privateAddress,
  privateValues,
  rememberField,
  rememberValue,
  snapshotValues,
} from "./private-values.ts";
import {
  NO_TICKETS,
  type RecordedSnapshot,
  runVaultAction,
  type SecretTickets,
  type VaultProgress,
  type VaultRequest,
} from "./vault-actions.ts";
import {
  createScriptLedger,
  DOCUMENT_PROBE_SCRIPT,
  documentId,
  RUNNER_SCRIPTS,
  refFacts,
  SCRIPT_TOOLS,
  type ScriptLedger,
} from "./vault-fill.ts";

export interface DownloadSink {
  write(input: DownloadWrite, signal: AbortSignal): Promise<DeviceResult>;
}

export const REFUSING_SINK: DownloadSink = {
  write: async () => ({
    status: "refused",
    code: "outside_allowance",
    detail: "No allowed folder takes downloads on this device yet.",
  }),
};

export interface BrowserFiles {
  read(path: string): Promise<Uint8Array | null>;
  remove(path: string): Promise<void>;
  purge(folder: string): Promise<void>;
  mkdir(folder: string): Promise<void>;
}

export interface ProxyRefusals {
  reset(): void;
  last(): string | null;
}

export interface BrowserAdapterOptions {
  readonly layout: BrowserLayout;
  readonly version: string;
  clientFor(partition: string): AgentBrowserClient;
  setRules(rules: ProxySiteRules): void;
  readonly refusals: ProxyRefusals;
  allowances(): BrowserAllowances;
  readonly sink: DownloadSink;
  readonly files: BrowserFiles;
  teardown(partition: string): Promise<void>;
  onStep?(step: BrowserStep): void;
  readonly tickets?: SecretTickets;
  readonly scripts?: ScriptLedger;
  pause?(ms: number): Promise<void>;
}

const CLICK_UNCHANGED_TRIES = 8;
const QUIET_UNCHANGED_TRIES = 2;
const UNANSWERED: ReadonlySet<string> = new Set(["outcome_unknown", "browser_timeout"]);

export const BROWSER_KINDS = [
  "browser.open",
  "browser.snapshot",
  "browser.press",
  "browser.fill",
  "browser.wait",
  "browser.extract",
  "browser.screenshot",
  "browser.download",
  "browser.sign_in",
  "browser.pay",
] as const satisfies readonly DeviceCommandKind[];
type BrowserKind = (typeof BROWSER_KINDS)[number];

const SCHEMAS: Record<BrowserKind, z.ZodType> = {
  "browser.open": BrowserOpenArgsSchema,
  "browser.snapshot": BrowserPageArgsSchema,
  "browser.press": BrowserPressArgsSchema,
  "browser.fill": BrowserFillArgsSchema,
  "browser.wait": BrowserWaitArgsSchema,
  "browser.extract": BrowserExtractArgsSchema,
  "browser.screenshot": BrowserPageArgsSchema,
  "browser.download": BrowserDownloadArgsSchema,
  "browser.sign_in": BrowserSignInArgsSchema,
  "browser.pay": BrowserPayArgsSchema,
};

const VAULT_KINDS: ReadonlySet<string> = new Set(["browser.sign_in", "browser.pay"]);

function scriptOf(tool: string, input: Record<string, unknown>): boolean {
  if (!SCRIPT_TOOLS.has(tool)) return false;
  return tool !== "agent_browser_eval" || !RUNNER_SCRIPTS.has(String(input.script));
}

interface CommonArgs {
  partition?: string;
  boundary?: DeviceSubBoundary;
}

class StepEnd extends Error {
  constructor(readonly result: DeviceResult) {
    super(result.status);
  }
}

export const NAVIGATION_KEYS: ReadonlySet<string> = new Set(["Tab", "Shift+Tab", "Escape"]);

const MACHINE_CODE = /^[a-z][a-z0-9_]{0,39}$/;

function failed(code: string, detail: string): never {
  throw new StepEnd({
    status: "failed",
    code: MACHINE_CODE.test(code) ? code : "browser_action",
    detail,
  });
}

function fail(result: Extract<AgentBrowserResult, { ok: false }>): never {
  const { code, detail } = explainFailure(result);
  failed(code, detail);
}

function refused(code: DeviceRefusal, detail: string): never {
  throw new StepEnd({ status: "refused", code, detail });
}

const UNKNOWN_ADDRESS = "";

function arrived(reached: string | null, target: string, left: string | null): boolean {
  if (reached === null || pageState(reached, null).origin !== pageState(target, null).origin)
    return false;
  if (URL.canParse(reached) && new URL(reached).href === new URL(target).href) return true;
  return left !== UNKNOWN_ADDRESS && reached !== left;
}

function selector(ref: string): string {
  return ref.startsWith("@") ? ref : `@${ref}`;
}

function outcomeOf(result: DeviceResult): BrowserStep["outcome"] {
  if (result.status === "confirmation_required") return "refused";
  return result.status;
}

const REFUSAL_DETAIL: Partial<Record<DeviceRefusal, string>> = {
  origin_not_allowed: "This website is not allowed on this device.",
  outside_boundary: "This workflow's approval names no websites.",
  private_address: "This address is on a private network and was not entered on this device.",
  credential_field: "SubKit does not type into password, one-time code or card fields.",
  secure_focus: "A password field is focused, so no screenshot was taken.",
};

function detailFor(code: DeviceRefusal): string {
  return REFUSAL_DETAIL[code] ?? "The browser refused this action.";
}

function asRefusal(code: string | null): DeviceRefusal {
  return code === "private_address" ? "private_address" : "origin_not_allowed";
}

const PAGE_TEXT_KINDS: ReadonlySet<BrowserKind> = new Set([
  "browser.open",
  "browser.snapshot",
  "browser.press",
  "browser.fill",
  "browser.wait",
  "browser.extract",
]);

type Handoff = "click" | "key";

const UNCERTAIN_DETAIL: Record<Handoff, string> = {
  click: "The click may have reached the page. SubKit does not repeat it.",
  key: "The key press may have reached the page. SubKit does not repeat it.",
};

function uncertain(handoff: Handoff): DeviceResult {
  return { status: "failed", code: "delivery_uncertain", detail: UNCERTAIN_DETAIL[handoff] };
}

function evidenceOf(state: PageState): DeviceEvidence {
  return { after_version: stateVersion(state) };
}

function vaultRefusal(result: DeviceResult): string | null {
  if (result.status !== "done") return null;
  const output = Object(result.output) as { outcome?: unknown; reason?: unknown };
  if (output.outcome !== "refused" && output.outcome !== "uncertain") return null;
  return typeof output.reason === "string" && MACHINE_CODE.test(output.reason)
    ? output.reason
    : String(output.outcome);
}

export interface BrowserAdapter extends DeviceAdapter {
  capture(partition: string, signal: AbortSignal): Promise<LiveImage>;
  handedBack(partition: string | undefined, typed: readonly FieldValue[]): Promise<void>;
  allowSitesOf(command: DeviceCommand): void;
}

type Call = (tool: string, input: Record<string, unknown>) => Promise<unknown>;

export function createBrowserAdapter(options: BrowserAdapterOptions): BrowserAdapter {
  const takenOver = new Set<string>();
  const redactedImage = async (call: Call, name: string, partition: string): Promise<Buffer> => {
    const scan = parseFieldScan(
      await call("agent_browser_eval", { script: FIELD_SCAN_SCRIPT }),
      takenOver.has(browserPlaceOf(partition).profile) ? "every_field" : "private_fields",
    );
    if (!scan.ok) failed("redaction_unavailable", "The screenshot could not be redacted.");
    if (scan.secure_focus) refused("secure_focus", detailFor("secure_focus"));
    const path = join(options.layout.captures, `${name}.png`);
    await options.files.mkdir(options.layout.captures);
    try {
      await call("agent_browser_screenshot", { path });
      const bytes = await options.files.read(path);
      if (bytes === null) failed("screenshot_missing", "The screenshot was not saved.");
      try {
        return redactPng(bytes, scan.rects);
      } catch (error) {
        if (error instanceof PngError)
          failed("redaction_unavailable", "The screenshot could not be redacted.");
        throw error;
      }
    } finally {
      await options.files.remove(path);
    }
  };

  const scripts = options.scripts ?? createScriptLedger();
  const tickets = options.tickets ?? NO_TICKETS;
  const claimed = new Set<string>();
  const recorded = new Map<string, RecordedSnapshot>();
  const seen = new Map<string, string>();
  const entered = new Map<string, PrivateValues>();
  const enteredIn = (partition: string): PrivateValues => {
    const { profile } = browserPlaceOf(partition);
    const values = entered.get(profile) ?? privateValues();
    entered.set(profile, values);
    return values;
  };
  const fieldsUnread = new Set<string>();
  const snapshotUnread = new Set<string>();
  const addresses = new Map<string, string | null>();
  const pause =
    options.pause ?? ((ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms)));
  const run = async (
    command: DeviceCommand,
    kind: BrowserKind,
    args: CommonArgs & Record<string, unknown>,
    signal: AbortSignal,
    page: { state: PageState | null },
    handed: { kind: Handoff | null },
    vault: VaultProgress,
  ): Promise<{ output: Record<string, unknown>; evidence: DeviceEvidence }> => {
    const partition = args.partition ?? DEFAULT_PARTITION;
    const browser = options.clientFor(partition);
    const client: typeof browser = {
      call(tool, input, signal) {
        if (scriptOf(tool, input)) scripts.mark(partition);
        return browser.call(tool, input, signal);
      },
    };
    const allowances = options.allowances();
    const decided = siteRulesFor(command, args.boundary?.sites, allowances);
    options.setRules(decided ?? CLOSED_RULES);
    if (decided === null) refused("outside_boundary", detailFor("outside_boundary"));
    const rules = decided;
    options.refusals.reset();
    await options.files.purge(options.layout.downloads);

    const call = async (tool: string, input: Record<string, unknown>) => {
      if (signal.aborted) throw new StepEnd({ status: "stopped" });
      const result = await client.call(tool, input, signal);
      if (signal.aborted) throw new StepEnd({ status: "stopped" });
      if (!result.ok) fail(result);
      return result.data;
    };

    const hand = async (kind: Handoff, tool: string, input: Record<string, unknown>) => {
      if (signal.aborted) throw new StepEnd({ status: "stopped" });
      handed.kind = kind;
      const result = await client.call(tool, input, signal);
      if (signal.aborted) throw new StepEnd({ status: "stopped" });
      if (!result.ok) {
        if (result.code !== "browser_timeout") handed.kind = null;
        fail(result);
      }
      return result.data;
    };

    const readState = async () => {
      const url = textOf(await call("agent_browser_get_url", {}), ["url", "value", "result"]);
      const title = textOf(await call("agent_browser_get_title", {}), ["title", "value", "result"]);
      page.state = pageState(url, title);
      addresses.set(partition, url);
      return { url, title, state: page.state };
    };

    const soft = async (tool: string, input: Record<string, unknown>) => {
      if (signal.aborted) throw new StepEnd({ status: "stopped" });
      const result = await client.call(tool, input, signal);
      if (signal.aborted) throw new StepEnd({ status: "stopped" });
      return result.ok ? result.data : null;
    };

    const record = async (snapshot: unknown) => {
      seen.set(partition, snapshotText(snapshot));
      const document = documentId(
        await soft("agent_browser_eval", { script: DOCUMENT_PROBE_SCRIPT }),
      );
      if (document !== null) recorded.set(partition, { document, facts: refFacts(snapshot) });
    };

    const told = (snapshot: unknown) => {
      const values = enteredIn(partition);
      if (snapshotUnread.delete(partition))
        for (const value of snapshotValues(snapshotText(snapshot))) values.alone.add(value);
      if (typeof snapshot !== "object" || snapshot === null) return snapshotText(snapshot);
      const { origin } = snapshot as { origin?: unknown };
      return {
        ...snapshot,
        ...(typeof origin === "string" ? { origin: privateAddress(origin, values) } : {}),
      };
    };

    const readFields = async () => {
      if (!fieldsUnread.has(partition)) return;
      const found = fieldValues(
        textOf(await soft("agent_browser_eval", { script: FIELD_VALUES_SCRIPT }), [
          "result",
          "value",
        ]),
      );
      if (found === null) return;
      fieldsUnread.delete(partition);
      for (const field of found) rememberField(enteredIn(partition), field);
    };

    const probe = async () =>
      pageProbe(await soft("agent_browser_eval", { script: PAGE_PROBE_SCRIPT }));

    const afterStep = async (
      unchanged_tries: number,
      before_tabs: ReadonlySet<string> | null = null,
    ) => {
      recorded.delete(partition);
      const settled = await settledPage({
        before: seen.get(partition) ?? null,
        unchanged_tries,
        probe,
        snapshot: () => soft("agent_browser_snapshot", SNAPSHOT_ARGS),
        pause,
      });
      const { url, title, state } = await settle();
      const evidence = evidenceOf(state);
      if (settled === null) return { output: { origin: state.origin }, evidence };
      await record(settled.snapshot);
      const blocked = pageBlock(settled.probe);
      const new_tab =
        before_tabs !== null &&
        openedTab(before_tabs, tabIds(await soft("agent_browser_tab_list", {})));
      return {
        output: {
          origin: state.origin,
          url: privateAddress(url, enteredIn(partition)),
          title,
          snapshot: told(settled.snapshot),
          ...(new_tab ? { new_tab } : {}),
          ...(blocked === null ? {} : { blocked }),
        },
        evidence,
      };
    };

    const settle = async () => {
      const read = await readState();
      const { url } = read;
      const target = url === null ? null : requestTarget(url);
      if (target === null || !targetAllowed(target, rules).ok) {
        const code = asRefusal(options.refusals.last());
        refused(code, detailFor(code));
      }
      return read;
    };

    await readFields();

    if (kind === "browser.open") {
      const url = String(args.url);
      const target = /^https?:/i.test(url) ? requestTarget(url) : null;
      if (target === null) refused("origin_not_allowed", detailFor("origin_not_allowed"));
      const allowed = targetAllowed(target, rules);
      if (!allowed.ok) refused(allowed.code, detailFor(allowed.code));
      recorded.delete(partition);
      if (signal.aborted) throw new StepEnd({ status: "stopped" });
      const opened = await client.call("agent_browser_open", { url: target.url }, signal);
      if (signal.aborted) throw new StepEnd({ status: "stopped" });
      if (!opened.ok) {
        const reached = UNANSWERED.has(explainFailure(opened).code)
          ? textOf(await soft("agent_browser_get_url", {}), ["url", "value", "result"])
          : null;
        const left = addresses.get(partition) ?? null;
        if (!arrived(reached, target.url, left)) fail(opened);
      }
      scripts.reset(partition);
      return await afterStep(QUIET_UNCHANGED_TRIES);
    }

    if (kind === "browser.snapshot") {
      recorded.delete(partition);
      const snapshot = await call("agent_browser_snapshot", SNAPSHOT_ARGS);
      await record(snapshot);
      const blocked = pageBlock(await probe());
      const { url, title, state } = await readState();
      return {
        output: {
          snapshot: told(snapshot),
          url: privateAddress(url, enteredIn(partition)),
          title,
          ...(blocked === null ? {} : { blocked }),
        },
        evidence: evidenceOf(state),
      };
    }

    if (VAULT_KINDS.has(kind)) {
      const request = { kind, args } as unknown as VaultRequest;
      const outcome = await runVaultAction(
        request,
        {
          call,
          attempt: async (tool, input) => {
            if (signal.aborted) throw new StepEnd({ status: "stopped" });
            const result = await client.call(tool, input, signal);
            if (signal.aborted) throw new StepEnd({ status: "stopped" });
            return result;
          },
          origin: async () => (await readState()).state.origin,
          scripted: () => scripts.ran(partition),
          recorded: () => recorded.get(partition) ?? null,
          hide: (value) => rememberValue(enteredIn(partition), value, true),
        },
        tickets,
        claimed,
        signal,
        vault,
      );
      if (outcome.submitted) recorded.delete(partition);
      const state = page.state ?? pageState(null, null);
      const after = outcome.submitted
        ? await readState().then(
            (read) => read.state,
            () => state,
          )
        : state;
      return { output: { ...outcome }, evidence: evidenceOf(after) };
    }

    if (kind === "browser.press") {
      const press = args as unknown as BrowserPressArgs;
      if (press.action === "click") {
        const tabs = tabIds(await soft("agent_browser_tab_list", {}));
        await hand("click", "agent_browser_click", { selector: selector(press.ref) });
        return await afterStep(CLICK_UNCHANGED_TRIES, tabs);
      }
      if (press.action === "key") {
        if (!NAVIGATION_KEYS.has(press.key)) {
          const scan = parseFieldScan(
            await call("agent_browser_eval", { script: FIELD_SCAN_SCRIPT }),
          );
          if (!scan.ok)
            failed("field_check_unavailable", "The focused field could not be checked.");
          if (scan.secure_focus) refused("credential_field", detailFor("credential_field"));
          await hand("key", "agent_browser_press", { key: press.key });
        } else await call("agent_browser_press", { key: press.key });
      } else
        await call("agent_browser_scroll", { direction: press.direction, amount: press.pixels });
      return await afterStep(handed.kind === "key" ? CLICK_UNCHANGED_TRIES : QUIET_UNCHANGED_TRIES);
    }

    if (kind === "browser.fill") {
      const fill = args as unknown as BrowserFillArgs;
      const target = selector(fill.ref);
      const attribute = async (name: string) =>
        textOf(await call("agent_browser_get_attr", { selector: target, name }), [
          "value",
          "attr",
          "result",
        ]);
      const field = {
        input_type: await attribute("type"),
        autocomplete: await attribute("autocomplete"),
      };
      if (isCredentialField(field)) refused("credential_field", detailFor("credential_field"));
      if (fill.mode === "select")
        await call("agent_browser_select", { selector: target, values: fill.values });
      else
        await call(fill.mode === "type" ? "agent_browser_type" : "agent_browser_fill", {
          selector: target,
          text: fill.text,
        });
      return await afterStep(QUIET_UNCHANGED_TRIES);
    }

    if (kind === "browser.wait") {
      const wait = args as unknown as BrowserWaitArgs;
      if (wait.for === "load") await call("agent_browser_wait_for_load", { state: wait.state });
      else if (wait.for === "text") await call("agent_browser_wait_for_text", { text: wait.text });
      else await call("agent_browser_wait_ms", { ms: wait.ms });
      return await afterStep(QUIET_UNCHANGED_TRIES);
    }

    if (kind === "browser.extract") {
      const extract = args as unknown as BrowserExtractArgs;
      const data = await call("agent_browser_get_text", {
        selector: extract.ref ? selector(extract.ref) : "body",
      });
      const { state } = await readState();
      return {
        output: { text: textOf(data, ["text", "value", "result"]) },
        evidence: evidenceOf(state),
      };
    }

    if (kind === "browser.screenshot") {
      const { state } = await readState();
      const image = await redactedImage(call, sha256Hex(command.command_id), partition);
      return {
        output: { image: { mime: "image/png", base64: image.toString("base64") } },
        evidence: { ...evidenceOf(state), screenshot_ref: `sha256:${sha256Hex(image)}` },
      };
    }

    const download = BrowserDownloadArgsSchema.parse(args);
    const named = downloadAllowed({ name: download.name, size: 1, mime: null });
    if (!named.ok) refused(named.code, "This file name or type cannot be downloaded.");
    const folder = join(options.layout.downloads, sha256Hex(command.command_id).slice(0, 16));
    const path = join(folder, download.name);
    await options.files.mkdir(folder);
    try {
      await call("agent_browser_download", { selector: selector(download.ref), path });
      const bytes = await options.files.read(path);
      if (bytes === null) failed("download_missing", "The download did not arrive.");
      const checked = downloadAllowed({ name: download.name, size: bytes.length, mime: null });
      if (!checked.ok) refused(checked.code, "This file cannot be downloaded.");
      const { state } = await readState();
      const written = await options.sink.write(
        { command, folder_id: download.folder_id, name: download.name, bytes },
        signal,
      );
      if (written.status !== "done") throw new StepEnd(written);
      return {
        output: { file: written.output, bytes: bytes.length },
        evidence: { ...written.evidence, ...evidenceOf(state) },
      };
    } finally {
      await options.files.purge(options.layout.downloads);
    }
  };

  return {
    name: "agent-browser",
    version: options.version,
    kinds: BROWSER_KINDS,
    allowSitesOf(command) {
      const { boundary } = Object(command.args) as CommonArgs;
      const rules = siteRulesFor(command, boundary?.sites, options.allowances());
      options.setRules(rules ?? CLOSED_RULES);
    },
    async handedBack(partition = DEFAULT_PARTITION, typed) {
      takenOver.add(browserPlaceOf(partition).profile);
      fieldsUnread.add(partition);
      snapshotUnread.add(partition);
      for (const { value, secret } of typed) rememberValue(enteredIn(partition), value, secret);
      addresses.set(partition, UNKNOWN_ADDRESS);
      recorded.delete(partition);
      seen.delete(partition);
    },
    async capture(partition, signal) {
      const client = options.clientFor(partition);
      const call: Call = async (tool, input) => {
        if (signal.aborted) throw new StepEnd({ status: "stopped" });
        const result = await client.call(tool, input, signal);
        if (!result.ok) fail(result);
        return result.data;
      };
      try {
        return {
          ok: true,
          png: await redactedImage(call, sha256Hex(`live:${partition}`), partition),
        };
      } catch (error) {
        const focused =
          error instanceof StepEnd &&
          error.result.status === "refused" &&
          error.result.code === "secure_focus";
        return { ok: false, reason: focused ? "secure_focus" : "unavailable" };
      }
    },
    async execute(command, signal) {
      const kind = command.kind as BrowserKind;
      const parsed = SCHEMAS[kind].safeParse(command.args);
      const page: { state: PageState | null } = { state: null };
      const handed: { kind: Handoff | null } = { kind: null };
      const vault: VaultProgress = { filled: false, submitting: false };
      let result: DeviceResult;
      let stopping: Promise<void> | null = null;
      const args = parsed.success ? (parsed.data as CommonArgs & Record<string, unknown>) : {};
      const partition = args.partition ?? DEFAULT_PARTITION;
      const onAbort = () => {
        stopping = options.teardown(partition);
      };
      signal.addEventListener("abort", onAbort, { once: true });
      try {
        if (!parsed.success) failed("invalid_args", "The browser command is not valid.");
        const done = await run(command, kind, args, signal, page, handed, vault);
        const output = PAGE_TEXT_KINDS.has(kind)
          ? (hideEverywhere(done.output, enteredIn(partition)) as Record<string, unknown>)
          : done.output;
        result = { status: "done", output, evidence: done.evidence };
      } catch (error) {
        if (signal.aborted) result = { status: "stopped" };
        else if (error instanceof StepEnd) result = error.result;
        else
          result = {
            status: "failed",
            code: "browser_action",
            detail: "The browser action failed.",
          };
      } finally {
        signal.removeEventListener("abort", onAbort);
      }
      if (signal.aborted) {
        if (stopping === null) stopping = options.teardown(partition);
        await stopping;
        result = { status: "stopped" };
      }
      if (handed.kind !== null && result.status !== "done") result = uncertain(handed.kind);
      if (vault.submitting && result.status !== "done")
        result = {
          status: "done",
          output: { filled: vault.filled, submitted: true, outcome: "uncertain" },
          evidence: page.state ? evidenceOf(page.state) : {},
        };
      const vaultReason = vaultRefusal(result);
      const step: BrowserStep = {
        action: kind,
        origin: page.state?.origin ?? null,
        title_sha256: page.state?.title_sha256 ?? null,
        outcome: outcomeOf(result),
        ...(result.status === "refused" || result.status === "failed" ? { code: result.code } : {}),
        ...(vaultReason ? { code: vaultReason } : {}),
      };
      options.onStep?.(step);
      if (result.status === "done")
        return { ...result, output: { ...(result.output as Record<string, unknown>), step } };
      return result;
    },
  };
}
