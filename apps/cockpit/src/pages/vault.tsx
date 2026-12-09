import { Page } from "@/components/cockpit/patterns";
import { VaultArea } from "@/features/vault";

export function VaultPage() {
  return (
    <Page kind="workspace" scroll="page" testId="vault-page" header={null}>
      <VaultArea />
    </Page>
  );
}
