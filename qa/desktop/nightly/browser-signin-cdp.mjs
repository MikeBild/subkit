// Drive the visible fixture pages on the runner's default browser.
import { writeFile } from "node:fs/promises";
import { setTimeout as delay } from "node:timers/promises";
import { pathToFileURL } from "node:url";
const [endpoint, origin, issuer, output] = process.argv.slice(2);
const result = { status: "inconclusive", callbackForged: false };
let stage = "validate-loopback";
try {
  if (endpoint !== "http://127.0.0.1:9222" ||
      ![origin, issuer].every(value => /^http:\/\/(?:127\.0\.0\.1|localhost):\d+$/.test(value))) throw Error();
  // bug #1611: the hosted Desktop job provides Playwright through QA_PLAYWRIGHT_MODULE (qa/node_modules).
  stage = "load-playwright";
  const playwrightModule = process.env.QA_PLAYWRIGHT_MODULE;
  const { chromium } = await import(playwrightModule ? pathToFileURL(playwrightModule).href : "playwright");
  stage = "attach-browser";
  const browser = await chromium.connectOverCDP(endpoint, { timeout: 15000 });
  stage = "find-desktop-login-page";
  const deadline = Date.now() + 30000;
  let page;
  while (!page && Date.now() < deadline) {
    const matches = browser.contexts().flatMap(ctx => ctx.pages()).filter(item => {
      const url = new URL(item.url());
      return url.origin === origin && url.pathname === "/v1/identity/login/start";
    });
    if (matches.length > 1) throw Error();
    [page] = matches;
    if (!page) await delay(250);
  }
  if (!page) throw Error();
  page.setDefaultTimeout(20000);
  stage = "choose-fixture-provider";
  await page.getByTestId("auth-provider-sso").click();
  await page.waitForURL(url => url.origin === issuer && url.pathname === "/authorize");
  stage = "authorize-fixture-user";
  await page.getByTestId("qa-oidc-continue").click();
  await page.waitForURL(url => url.origin === origin && url.pathname === "/v1/identity/desktop-login/confirm");
  stage = "confirm-desktop-login";
  await page.getByTestId("desktop-login-confirm").locator('button[name="decision"][value="approve"]').click();
  result.status = "confirmed";
} catch (error) {
  result.reason = stage;
  // A bounded cause for the receipt; the local origins and any query string (codes, state) stay out of it.
  const text = `${error?.code ? `${error.code}: ` : ""}${error?.message ?? ""}`;
  const redacted = [[origin, "<local engine>"], [issuer, "<local issuer>"]]
    .reduce((value, [from, to]) => (from ? value.split(from).join(to) : value), text);
  const cause = redacted.replace(/\?[^\s"'`]+/g, "?<redacted>").replace(/\s+/g, " ").trim();
  if (cause) result.error = cause.slice(0, 300);
}
await writeFile(output, JSON.stringify(result) + "\n");
// Detach and leave Chrome open for the native external-protocol prompt.
process.exit(result.status === "confirmed" ? 0 : 1);
