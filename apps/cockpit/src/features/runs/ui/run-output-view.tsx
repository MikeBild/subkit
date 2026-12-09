import type { FieldTitles } from "@catalog/catalog/record.ts";
import { ResultViewer } from "@catalog/react/ResultView.tsx";
import { VaultRevealProvider } from "@catalog/react/VaultItemView.tsx";
import { revealVault } from "@/features/vault";
import { runResultPayload } from "../model/run-result";

export function RunOutputView({
  value,
  label,
  heading,
  compact = false,
  fieldTitles,
  testId,
}: {
  value: unknown;
  label: string;
  heading?: "h2" | "h3" | undefined;
  compact?: boolean | undefined;
  fieldTitles?: FieldTitles | undefined;
  testId: string;
}) {
  const payload = runResultPayload(value);
  if (!payload) return null;
  return (
    <div data-testid={testId} className="min-w-0">
      <VaultRevealProvider value={revealVault}>
        <ResultViewer
          payload={payload}
          label={label}
          heading={heading}
          compact={compact}
          fieldTitles={fieldTitles}
        />
      </VaultRevealProvider>
    </div>
  );
}
