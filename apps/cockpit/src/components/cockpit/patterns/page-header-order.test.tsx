import { expect, test } from "bun:test";
import { TopPageHeader } from "./page-header";
import { renderInRouter } from "./test-utils";

test("every list page shows the summary and help left, the primary action and then the overflow menu right", async () => {
  const html = await renderInRouter(
    <TopPageHeader
      title="Connectors"
      summary="25 Connectors"
      help="Wozu"
      menu={<button type="button" data-testid="menu" />}
      action={<button type="button" data-testid="primary" />}
    />,
  );
  expect(html.indexOf('data-testid="page-help"')).toBeLessThan(
    html.indexOf('data-testid="primary"'),
  );
  expect(html.indexOf('data-testid="primary"')).toBeLessThan(html.indexOf('data-testid="menu"'));
});
