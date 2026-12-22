import {
  type ApprovalClass,
  approvalClassOf,
  type FixedApprovalClass,
  isSwitchableApprovalClass,
} from "@shared/approval-classes.ts";
import { findSecretSpans, isLogSensitiveKey, SENSITIVE_KEY_PATTERN } from "../logging/index.ts";

const SCAN_DEPTH = 12;

function credentialIn(value: unknown, depth: number): boolean {
  if (typeof value === "string") return findSecretSpans(value).length > 0;
  if (value === null || typeof value !== "object") return false;
  if (depth > SCAN_DEPTH) return true;
  if (Array.isArray(value)) return value.some((item) => credentialIn(item, depth + 1));
  return Object.entries(value).some(
    ([key, item]) =>
      ((isLogSensitiveKey(key) || SENSITIVE_KEY_PATTERN.test(key)) &&
        typeof item === "string" &&
        item.trim().length > 0) ||
      credentialIn(item, depth + 1),
  );
}

export function carriesCredential(args: Record<string, unknown>): boolean {
  return credentialIn(args, 0);
}

export function approvalClassFor(
  tool: string,
  args: Record<string, unknown>,
): ApprovalClass | null {
  const base = approvalClassOf(tool);
  if (base === null) return null;
  return carriesCredential(args) ? "credentials" : base;
}

export function fixedApprovalClass(
  tool: string,
  args: Record<string, unknown>,
): FixedApprovalClass | null {
  const id = approvalClassFor(tool, args);
  return id !== null && !isSwitchableApprovalClass(id) ? id : null;
}
