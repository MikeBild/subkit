import { expect, test } from "bun:test";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render } from "@/components/cockpit/patterns/test-utils";
import { VaultActivitySkeleton } from "./detail-parts";
import { PaymentRowsSkeleton, PaymentsSection } from "./payments";
import { VaultCollection } from "./ui/vault-collection";

test("a pending vault draws the collection skeleton with its toolbar, not an empty list", () => {
  const html = render(
    <VaultCollection entries={[]} loading permissions={["vault:read"]} onOpen={() => {}} />,
  );
  expect(html).toContain('data-testid="vault-loading"');
  expect(html).toContain('data-slot="collection-skeleton"');
  expect(html).toContain('type="search"');
  expect(html).toContain("size-8 shrink-0 rounded-full");
  expect(html).not.toContain('data-testid="vault-list"');
  expect(html).not.toContain('data-slot="empty-state"');
});

function pendingPayments(linkedId: string | null) {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false, staleTime: Infinity, enabled: false } },
  });
  return render(
    <QueryClientProvider client={client}>
      <PaymentsSection linkedId={linkedId} onLinkHandled={() => {}} />
    </QueryClientProvider>,
  );
}

test("pending payments stay hidden unless a payment link is open, then show matched rows", () => {
  expect(pendingPayments(null)).not.toContain("vault-payments");
  const linked = pendingPayments("6f1c2b9e-4a7d-4c1e-9b3a-2d5e8f7a1c04");
  expect(linked).toContain('data-testid="vault-payments-loading"');
  expect(linked).toContain('data-slot="payment-rows-skeleton"');
  expect(linked).not.toContain("vault-payments-empty");
});

test("activity and payment skeletons reuse the loaded row shapes", () => {
  const activity = render(<VaultActivitySkeleton rows={2} />);
  expect(activity.split("flex items-center gap-3 rounded-lg border px-3 py-2 text-sm").length).toBe(
    3,
  );
  const payments = render(<PaymentRowsSkeleton />);
  expect(payments).toContain("px-4 py-1");
  expect(payments).toContain("flex flex-wrap items-center gap-3 py-3");
});
