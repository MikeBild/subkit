import { ResultViewer } from "@catalog/react/ResultView.tsx";
import { VaultRevealProvider } from "@catalog/react/VaultItemView.tsx";
import { revealVault } from "@/features/vault";
import { runResultPayload } from "../model/run-result";

export function RunOutputView({
  value,
  label,
  testId,
}: {
  value: unknown;
  label: string;
  testId: string;
}) {
  const payload = runResultPayload(value);
  if (!payload) return null;
  return (
    <div data-testid={testId} className="min-w-0">
      <VaultRevealProvider value={revealVault}>
        <ResultViewer payload={payload} label={label} />
      </VaultRevealProvider>
    </div>
  );
}
