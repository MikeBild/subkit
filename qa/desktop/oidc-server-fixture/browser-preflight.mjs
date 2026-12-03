#!/usr/bin/env node
/**
 * Browser-side preflight only. It proves the signed Engine accepts generic OIDC
 * and reaches the real Desktop confirmation screen. It intentionally does NOT
 * submit the confirmation form, follow subkit://callback, exchange a code, or
 * create a Desktop profile.
 */
import { createHash, randomBytes, randomUUID } from "node:crypto";
import { readFile, writeFile } from "node:fs/promises";

const engine = process.env.QA_ENGINE_ORIGIN;
const version = process.env.QA_VERSION;
const evidence = process.env.QA_OIDC_EVIDENCE;
const coldStart = process.env.QA_OIDC_COLD_START === "1";
const labels = JSON.parse(await readFile(new URL("../normal-signin-navigation.json", import.meta.url), "utf8"));
const issuer = process.env.QA_OIDC_ISSUER_ORIGIN;
if (!engine?.startsWith("http://127.0.0.1:") || !version || !evidence) {
  throw new Error("QA_ENGINE_ORIGIN, QA_VERSION and QA_OIDC_EVIDENCE are required");
}
const { chromium } = await import("playwright");
const verifier = randomBytes(48).toString("base64url");
const challenge = createHash("sha256").update(verifier).digest("base64url");
const state = randomBytes(24).toString("base64url");
const deviceId = randomUUID();
const pageResult = { suite: "desktop_generic_oidc_preflight", release: version, engine_mode: process.env.QA_OIDC_ENGINE_MODE, cases: [] };
const browser = await chromium.launch({ headless: true, executablePath: process.env.QA_CHROMIUM_EXECUTABLE });
try {
  const page = await browser.newPage({locale: "en-US"});
  const statuses = {};
  let desktopConfirmPosts = 0;
  page.on("request", (request) => {
    if (request.method() === "POST" &&
        new URL(request.url()).pathname === "/v1/identity/desktop-login/confirm") desktopConfirmPosts++;
  });
  page.on("response", (response) => {
    const url = new URL(response.url());
    if (url.origin !== engine) return;
    if (["/v1/identity/login/callback", "/v1/identity/desktop-login/start"].includes(url.pathname)) {
      statuses[url.pathname] = response.status();
    }
  });
  pageResult.http_statuses = statuses;
  if (!coldStart) {
    await page.goto(`${engine}/v1/identity/login/start`, {
      waitUntil: "domcontentloaded",
    });
    await page.getByTestId("auth-provider-sso").click();
    await page.getByTestId("qa-oidc-continue").click();
    await page.waitForURL((url) => url.origin === engine && url.pathname.startsWith("/cockpit"), {
      timeout: 30_000,
    });
    pageResult.cases.push({
      id: "browser-generic-oidc-login",
      status: "passed",
      expected: "An ordinary browser OIDC authorization-code flow returns to Cockpit.",
      actual: "The signed Engine returned the browser to a Cockpit path after the IdP page.",
    });

  }
  const desktopStart = new URL("/v1/identity/desktop-login/start", engine);
  desktopStart.search = new URLSearchParams({
    code_challenge: challenge,
    code_challenge_method: "S256",
    state,
    device_id: deviceId,
    device_label: "QA fixture Desktop",
    app_version: version,
    redirect_uri: "subkit://callback",
  }).toString();
  await page.goto(desktopStart.href, { waitUntil: "domcontentloaded" });
  if (coldStart) {
    const chooser = page.getByRole("link", { name: labels.oidcChooser[0], exact: true });
    await chooser.waitFor({ state: "visible", timeout: 15_000 });
    const chooserURL = new URL(page.url());
    const issuerContinue = page.getByRole("button", { name: labels.oidcIssuer[0], exact: true });
    if (chooserURL.origin !== engine || chooserURL.pathname !== "/v1/identity/login/start"
        || !await page.getByTestId("auth-provider-sso").isVisible() || await issuerContinue.count() !== 0) {
      throw new Error("Fresh Desktop sign-in must render the Engine work-account chooser before the IdP");
    }
    await chooser.click();
    await issuerContinue.waitFor({ state: "visible", timeout: 15_000 });
    const issuerURL = new URL(page.url());
    if (!issuer || issuerURL.origin !== issuer || issuerURL.pathname !== "/authorize"
        || !await page.getByTestId("qa-oidc-continue").isVisible()) {
      throw new Error("The visible Continue button must belong to the fixture issuer");
    }
    await issuerContinue.click();
    pageResult.cold_start = {
      chooser: { path: chooserURL.pathname, label: labels.oidcChooser[0], role: "link" },
      issuer: { path: issuerURL.pathname, label: labels.oidcIssuer[0], role: "button" },
      issuer_continue_before_chooser_click: 0,
    };
  }
  const form = page.getByTestId("desktop-login-confirm");
  await form.waitFor({ state: "visible", timeout: 15_000 });
  const signIn = form.getByRole("button", { name: labels.oidcConfirmation[0], exact: true });
  const heading = page.getByRole("heading", { name: labels.oidcConfirmationHeading[0], exact: true });
  const account = page.getByText("desktop-fixture@example.test", { exact: true });
  if (!(await signIn.isVisible()) || !(await heading.isVisible()) || !(await account.isVisible())) {
    throw new Error("Desktop confirmation heading, synthetic account, or Sign in control was missing");
  }
  const confirmURL = new URL(page.url());
  if (confirmURL.origin !== engine || confirmURL.pathname !== "/v1/identity/desktop-login/confirm") {
    throw new Error("The Desktop consent form must belong to the fixture Engine");
  }
  pageResult.confirmation = {
    path: confirmURL.pathname,
    visible_heading: "Sign in to SubKit Desktop",
    synthetic_account_visible: true,
    sign_in_button_visible: true,
    form_posts: desktopConfirmPosts,
  };
  if (desktopConfirmPosts !== 0) throw new Error("Unexpected Desktop confirmation form submission");
  pageResult.cases.push({
    id: "browser-desktop-authorization-pending",
    status: "inconclusive",
    expected: "A normal browser session reaches the signed Engine's Desktop confirmation screen.",
    actual: "Confirmation was visible but deliberately not submitted: no subkit callback, code exchange, or native profile occurred.",
    limitation: "This is a server/browser authorization preflight, not a native Desktop sign-in.",
  });
} catch (error) {
  pageResult.cases.push({
    id: "browser-generic-oidc-or-desktop-preflight",
    status: "failed",
    expected: "Generic OIDC browser login and Desktop confirmation are reachable.",
    actual: error instanceof Error ? error.message.replace(/https?:\/\/[^\s]+/g, "[url]") : "unknown failure",
  });
  process.exitCode = 1;
} finally {
  await browser.close();
  await writeFile(evidence, JSON.stringify(pageResult, null, 2) + "\n", { mode: 0o600 });
  process.stdout.write(JSON.stringify({ suite: pageResult.suite, cases: pageResult.cases.map(({ id, status }) => ({ id, status })) }) + "\n");
}
