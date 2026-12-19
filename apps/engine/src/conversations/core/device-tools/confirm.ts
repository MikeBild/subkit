import { createHash } from "node:crypto";
import { CONFIRMATION_TARGET_MAX } from "@shared/device/protocol.ts";
import {
  DEVICE_STEP_COPY,
  type DeviceStepCopy,
  type DeviceStepLocale,
} from "@shared/i18n/device-step.ts";
import type { DeviceStep } from "../../instruction-cover/job.ts";

export interface StepGesture {
  readonly role?: string | null;
  readonly key?: string | null;
}

const NAME_MAX = 160;

function shortened(name: string): string {
  const letters = [...name];
  if (letters.length <= NAME_MAX) return name;
  const half = Math.floor((NAME_MAX - 3) / 2);
  return `${letters.slice(0, half).join("")} … ${letters.slice(-half).join("")}`;
}

function placeOf(step: DeviceStep): string {
  const target = step.target ?? "";
  return target.startsWith("https://") ? target.slice("https://".length) : target;
}

function pageOf(step: DeviceStep): string {
  const url = step.url ?? "";
  if (!URL.canParse(url)) return placeOf(step);
  const { pathname } = new URL(url);
  return `${placeOf(step)}${pathname === "/" ? "" : pathname}`;
}

function browserTarget(
  tool: string,
  step: DeviceStep,
  copy: DeviceStepCopy,
  gesture: StepGesture,
): string | null {
  const place = placeOf(step);
  if (place.length === 0) return null;
  if (tool === "browser_open") return copy.open(pageOf(step));
  const name =
    step.name === null || step.name.length === 0 ? null : copy.quote(shortened(step.name));
  if (tool === "browser_fill") return name === null ? null : copy.fill(name, place);
  if (tool !== "browser_press") return null;
  if (gesture.key) return copy.key(copy.quote(gesture.key), place);
  if (name === null) return copy.clickUnnamed(place);
  return gesture.role === "link" ? copy.openLink(name, place) : copy.click(name, place);
}

export function confirmationTarget(
  tool: string,
  step: DeviceStep,
  locale: DeviceStepLocale,
  gesture: StepGesture = {},
): string {
  const copy = DEVICE_STEP_COPY[locale];
  const named = browserTarget(tool, step, copy, gesture);
  const parts = [
    ...(named === null ? [shortened(step.name ?? tool), step.target ?? ""] : [named]),
    step.always_ask === null ? "" : copy.effect[step.always_ask],
  ];
  const values = step.values.map(copy.quote);
  const joined = (shown: readonly string[]) =>
    [...parts, ...shown].filter((part) => part.length > 0).join(" · ");
  const text = joined(values);
  for (let shown = values.length - 1; shown > 0 && text.length > CONFIRMATION_TARGET_MAX; shown--) {
    const counted = joined([...values.slice(0, shown), `+${values.length - shown}`]);
    if (counted.length <= CONFIRMATION_TARGET_MAX) return counted;
  }
  return text.length <= CONFIRMATION_TARGET_MAX
    ? text
    : `${text.slice(0, CONFIRMATION_TARGET_MAX - 1)}…`;
}

export function bindingHash(p: {
  readonly device_id: string;
  readonly kind: string;
  readonly args: unknown;
  readonly target: string;
}): string {
  return createHash("sha256")
    .update(JSON.stringify(["local_step", p.device_id, p.kind, p.args, p.target]))
    .digest("hex");
}

export function confirmationQuestion(locale: DeviceStepLocale, target: string): string {
  return DEVICE_STEP_COPY[locale].question(target);
}
