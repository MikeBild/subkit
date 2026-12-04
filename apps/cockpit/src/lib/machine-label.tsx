import type { Translate, TranslationKey } from "@/lib/i18n";
import { useI18n } from "@/lib/i18n-context";

export interface CatalogLabel {
  text: string;
  machine: boolean;
}

export function catalogLabel(
  value: string,
  key: TranslationKey | undefined,
  t: Translate,
): CatalogLabel {
  return key ? { text: t(key), machine: false } : { text: value, machine: true };
}

/**
 * Raw engine text, folded under „Technische Angaben“ (R6, R9): the sentence around it says
 * what happened; whoever needs the original words opens the fold.
 */
export function EngineWording({ text, testId }: { text: string; testId?: string }) {
  const { t } = useI18n();
  return (
    <details
      className="mt-1 block text-xs font-normal text-muted-foreground"
      data-engine-wording="true"
      data-testid={testId}
    >
      <summary className="cursor-pointer select-none">{t("common.engineWordingLabel")}</summary>
      <span lang="en" className="mt-1 block [overflow-wrap:anywhere]">
        {text}
      </span>
    </details>
  );
}

export function LabelText({ label }: { label: CatalogLabel }) {
  return label.machine ? (
    <code className="font-mono text-xs [overflow-wrap:anywhere]" data-machine-value="true">
      {label.text}
    </code>
  ) : (
    label.text
  );
}
