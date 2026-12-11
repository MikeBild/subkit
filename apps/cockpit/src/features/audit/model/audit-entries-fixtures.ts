import { type TranslationKey, translate } from "@/lib/i18n";
import { type AuditEntry, ENTRY } from "./audit-samples";

export type { AuditEntry };
export { ENTRY };

export const entry = (patch: Partial<AuditEntry>): AuditEntry => ({ ...ENTRY, ...patch });

export const deText = (key: TranslationKey): string => translate("de", key);
