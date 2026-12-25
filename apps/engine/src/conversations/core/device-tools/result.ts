import { FILE_DIALOG_REFUSAL } from "@shared/device/computer.ts";
import { pageAddress } from "@shared/device/page-address.ts";
import { untrustedPayload } from "@shared/untrusted-content.ts";
import type { StepOutcome } from "../../../devices/core/command-state.ts";
import { NOTHING_CHANGED } from "../../../devices/core/local-confirmation.ts";
import { isVaultTool } from "./catalog.ts";
import {
  ACTION_BUDGET_CHARS,
  pageChange,
  READ_BUDGET_CHARS,
  readablePage,
  readableTree,
  textWindow,
} from "./page-window.ts";
import {
  type PageMeta,
  type PageSnapshot,
  pageMeta,
  parseBrowserSnapshot,
  parseWindowSnapshot,
  type WindowSnapshot,
  windowAfter,
} from "./snapshot.ts";

export interface DeviceToolFailure {
  readonly ok: false;
  readonly error_code: string;
  readonly message: string;
  readonly data: Record<string, unknown>;
}

export type DeviceToolOutput =
  | { readonly ok: true; readonly data: Record<string, unknown> }
  | DeviceToolFailure;

type Bag = Record<string, unknown>;

function bag(value: unknown): Bag {
  return value !== null && typeof value === "object" && !Array.isArray(value) ? (value as Bag) : {};
}

function pick(source: Bag, keys: readonly string[]): Bag {
  return Object.fromEntries(keys.filter((key) => key in source).map((key) => [key, source[key]]));
}

export interface ReadView {
  readonly offset?: number;
  readonly before?: unknown;
}

function more(call_id: string, next_offset: number | null, total: number): Bag {
  return next_offset === null
    ? {}
    : { more: { continue_from: call_id, offset: next_offset }, total_chars: total };
}

const BLOCKED_HINT =
  "This website does not let SubKit read the page. Do not repeat the step. Use another source, or hand the browser to the person if only they can pass the check.";

function pageHead(page: PageSnapshot, meta: PageMeta, call_id: string): Bag {
  return {
    snapshot_id: call_id,
    origin: page.origin,
    ...(meta.url === null && meta.title === null
      ? {}
      : { address: untrustedPayload("page", { url: pageAddress(meta.url), title: meta.title }) }),
    ...(meta.new_tab ? { new_tab: true } : {}),
    ...(meta.blocked === null ? {} : { blocked: meta.blocked, hint: BLOCKED_HINT }),
  };
}

const UNCHANGED_HINT =
  "The page did not change. Do not repeat this step; choose another control or another way.";

function afterBrowserAction(output: unknown, call_id: string, view: ReadView): Bag {
  const page = parseBrowserSnapshot(output);
  if (page.text.length === 0) return { done: true, origin: page.origin };
  const meta = pageMeta(output);
  const head = { done: true, ...pageHead(page, meta, call_id) };
  const text = readablePage(page.text, meta.url);
  const earlier = view.before === undefined ? null : parseBrowserSnapshot(view.before);
  if (earlier && earlier.text.length > 0 && pageMeta(view.before).url === meta.url) {
    if (earlier.text === page.text)
      return { ...head, unchanged: true, ...(meta.blocked ? {} : { hint: UNCHANGED_HINT }) };
    const change = pageChange(readablePage(earlier.text, meta.url), text);
    if (change.added.length < text.length / 2) {
      const shown = textWindow(change.added, 0, ACTION_BUDGET_CHARS);
      return {
        ...head,
        changes: untrustedPayload("page", shown.text),
        removed_lines: change.removed_lines,
        ...(shown.next_offset === null ? {} : more(call_id, 0, text.length)),
      };
    }
  }
  const moved = earlier === null || pageMeta(view.before).url !== meta.url;
  const shown = textWindow(text, 0, moved ? READ_BUDGET_CHARS : ACTION_BUDGET_CHARS);
  return {
    ...head,
    page: untrustedPayload("page", shown.text),
    ...more(call_id, shown.next_offset, shown.total),
  };
}

function windowData(
  window: WindowSnapshot | null,
  call_id: string,
  offset: number,
  budget: number,
): Bag {
  const shown = textWindow(readableTree(window?.tree ?? null), offset, budget);
  return {
    snapshot_id: window?.snapshot_id ?? null,
    window_id: window?.window_id ?? null,
    app: window?.app ?? null,
    window: untrustedPayload("window", shown.text),
    ...more(call_id, shown.next_offset, shown.total),
  };
}

const WINDOW_UNCHANGED_HINT =
  "The window looks the same as before. Check whether the step had the effect you need before you repeat it.";

function afterAppAction(output: unknown, call_id: string): Bag {
  const out = bag(output);
  const head = { done: true, ...pick(out, ["delivery"]) };
  const window = windowAfter(output);
  if (window === null) return head;
  return {
    ...head,
    ...(out.unchanged === true ? { unchanged: true, hint: WINDOW_UNCHANGED_HINT } : {}),
    ...windowData(window, call_id, 0, ACTION_BUDGET_CHARS),
  };
}

export function successData(
  tool: string,
  output: unknown,
  call_id: string,
  view: ReadView = {},
): Bag {
  const out = bag(output);
  switch (tool) {
    case "browser_snapshot": {
      const page = parseBrowserSnapshot(output);
      const meta = pageMeta(output);
      const shown = textWindow(
        readablePage(page.text, meta.url),
        view.offset ?? 0,
        READ_BUDGET_CHARS,
      );
      return {
        ...pageHead(page, meta, call_id),
        page: untrustedPayload("page", shown.text),
        ...more(call_id, shown.next_offset, shown.total),
      };
    }
    case "browser_extract": {
      const shown = textWindow(String(out.text ?? ""), view.offset ?? 0, READ_BUDGET_CHARS);
      return {
        origin: bag(out.step).origin ?? null,
        page: untrustedPayload("page", shown.text),
        ...more(call_id, shown.next_offset, shown.total),
      };
    }
    case "browser_screenshot":
    case "computer_screenshot":
      return { shown_in_live_view: true, ...pick(out, ["width", "height", "redacted", "sha256"]) };
    case "computer_apps":
      return { windows: untrustedPayload("window", out.windows ?? []) };
    case "computer_snapshot":
      return windowData(
        parseWindowSnapshot(output) ?? windowAfter(output),
        call_id,
        view.offset ?? 0,
        READ_BUDGET_CHARS,
      );
    case "files_list":
      return {
        entries: untrustedPayload("listing", out.entries ?? []),
        ...pick(out, ["truncated", "omitted"]),
      };
    case "files_read":
      return { file: untrustedPayload("file", out.text ?? ""), ...pick(out, ["size", "sha256"]) };
    default:
      if (isVaultTool(tool)) return { done: true, origin: bag(out.step).origin ?? null };
      if (tool.startsWith("browser_")) return afterBrowserAction(output, call_id, view);
      if (tool.startsWith("computer_")) return afterAppAction(output, call_id);
      return { done: true, ...pick(out, ["items", "replaced", "previous_in_trash", "created"]) };
  }
}

const CHANGED_UNKNOWN = new Set(["device_lost_during_write", "delivery_uncertain"]);

export function changedUnknownCode(code: unknown): boolean {
  return typeof code === "string" && CHANGED_UNKNOWN.has(code);
}

export function changedUnknown(output: DeviceToolOutput): boolean {
  return !output.ok && changedUnknownCode(output.error_code);
}

export const CHECK_FIRST =
  "The input may have reached the page or app. Read the page or app (snapshot or extract) before you repeat this step; never repeat it blindly.";

export function deviceToolOutput(
  tool: string,
  outcome: StepOutcome,
  call_id: string,
  view: ReadView = {},
): DeviceToolOutput {
  if (outcome.status === "succeeded")
    return { ok: true, data: successData(tool, outcome.output, call_id, view) };
  const code = outcome.code ?? "device_failed";
  const message = outcome.message ?? "The device could not run this step.";
  return {
    ok: false,
    error_code: code,
    message,
    data: {
      status: outcome.status,
      ...(CHANGED_UNKNOWN.has(code) ? {} : { nothing_changed: NOTHING_CHANGED }),
      ...(code === "delivery_uncertain" ? { check_first: CHECK_FIRST } : {}),
      ...(code === "blocked_app" && message.includes(FILE_DIALOG_REFUSAL.en)
        ? { refusal: FILE_DIALOG_REFUSAL }
        : {}),
    },
  };
}

const STOP_MESSAGES: Readonly<Record<string, string>> = {
  no_snapshot: "Take a snapshot first: actions on refs need the snapshot taken right before them.",
  snapshot_used:
    "The page or window may have changed since the last snapshot. Take a new snapshot and use its refs.",
  other_snapshot: "This ref belongs to an older snapshot. Take a new snapshot and use its refs.",
  unknown_ref: "This ref is not in the latest snapshot. Take a new snapshot and use its refs.",
  stale: "The page changed since it was checked. Take a new snapshot and try again.",
  no_progress:
    "This step ran three times without changing the page. Do not repeat it. Try another control or another source, or hand the browser to the person.",
  no_page_open:
    "No page is open in this chat, so there is nothing to hand over. Open the page first. If it cannot be opened, tell the person what stops it.",
  handover_declined:
    "The person already said they do not want to do this step here. Finish what is possible without it and say what stays open.",
  nothing_to_continue:
    "There is no earlier reading with this continue_from here. Take a new snapshot or extract the page again.",
  no_device: "No device of this person offers this capability right now.",
  choose_device: "Several devices can do this. Name one with device_id.",
  not_started_by_person:
    "Only the person of this device may start local steps on it, from a chat or a task of their own.",
  outside_device_boundary: "This is outside what the device allows.",
  other_job: "This step belongs to another request.",
  job_expired: "The request this step belonged to has ended.",
  origin_not_secure: "SubKit uses vault items only on https pages (or on this computer).",
  origin_mismatch:
    "The origin you named is not the origin of the snapshot. Compare the exact origin of the page; a look-alike address is a different website.",
  origin_not_bound:
    "This login is not saved for this website. Check the exact origin; ask the person whether the login belongs to this site, and let them add the website to the login in the vault.",
  vault_item_not_found:
    "There is no such vault item you may use. Ask the person to save it in the vault through a private form; never ask for the value in the chat.",
  vault_item_forbidden: "You may not use this vault item.",
  vault_item_changed: "The vault item changed since it was approved. Ask again.",
  totp_missing: "This login has no one-time code key. Hand the browser to the person for the code.",
  already_used:
    "This was already submitted once, or its outcome is uncertain. Never submit again: take a snapshot and check the page.",
  payment_not_approved:
    "The payment was not approved with the card's security code, so nothing was paid.",
};

export function stoppedOutput(code: string, detail: string | null = null): DeviceToolFailure {
  const base = STOP_MESSAGES[code] ?? "SubKit did not run this step.";
  return {
    ok: false,
    error_code: code,
    message: `${base} ${NOTHING_CHANGED.en}`,
    data: { status: "not_run", ...(detail ? { detail } : {}), nothing_changed: NOTHING_CHANGED },
  };
}
