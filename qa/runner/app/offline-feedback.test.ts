import { expect, test } from "bun:test";
import { readFile } from "node:fs/promises";

test("bug #1103: offline feedback uses the account menu after disconnecting", async () => {
  const source = await readFile("qa/chat-first/support-fallback.journey.ts", "utf8");
  const disconnected = source.indexOf("await context.setOffline(true)");
  const opens = [
    ...source.matchAll(/await page\.getByTestId\("account-report-problem"\)\.click\(\)/g),
  ];
  expect(disconnected).toBeGreaterThan(-1);
  expect(opens).toHaveLength(2);
  for (const open of opens) {
    expect(open.index).toBeGreaterThan(disconnected);
    expect(source.slice(0, open.index).trimEnd()).toEndWith(
      'await page.getByTestId("account-menu-trigger").click();',
    );
  }
  expect(source).not.toContain('getByTestId("feedback-open")');
  expect(source).toContain("expect(delivered).toEqual([])");
  expect(source).toContain("expect(await filingsMentioning(journey.admin, marker)).toBe(0)");
  expect(source).toContain('getByTestId("feedback-waiting")');
  expect(source).toContain("expect(delivered.filter((status) => status === 201)).toHaveLength(1)");
});
