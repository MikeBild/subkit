import { expect, test } from "bun:test";
import { render } from "@/components/cockpit/patterns/test-utils";
import { ConfirmationsSection } from "./confirmations";
import { PromptCacheSection } from "./prompt-cache";
import { SpendPanelView } from "./spend-panel";

const unread = { state: "unreadable" } as never;

test("pending prompt cache draws bar rows, not a tile or a none line", () => {
  const html = render(<PromptCacheSection read={unread} pending onRetry={() => {}} />);
  expect(html).toContain('data-testid="usage-prompt-cache-loading"');
  expect(html).toContain("divide-y rounded-lg border");
  expect(html).toContain("sm:grid-cols-[minmax(0,2fr)_minmax(0,3fr)_4.5rem]");
  expect(html).not.toContain('data-slot="tile-skeleton"');
  expect(html).not.toContain("usage-prompt-cache-none");
  expect(html).not.toContain("usage-prompt-cache-unreadable");
});

test("pending confirmations draw the summary line and the tool toggle, not a tile", () => {
  const html = render(<ConfirmationsSection read={unread} pending onRetry={() => {}} />);
  expect(html).toContain('data-testid="usage-confirmations-loading"');
  expect(html).not.toContain('data-slot="tile-skeleton"');
  expect(html).not.toContain("usage-confirmations-unreadable");
});

test("the spend panel loads with an amount and a meter with its label row", () => {
  const html = render(
    <SpendPanelView
      panel={null}
      loading
      usd={String}
      intent={null}
      saving={false}
      saveError={null}
      onRaise={() => {}}
      onContinue={() => {}}
    />,
  );
  expect(html).toContain('role="status"');
  expect(html).toContain('data-slot="meter-skeleton"');
  expect(html).toContain("flex min-w-0 flex-col gap-1.5");
});
