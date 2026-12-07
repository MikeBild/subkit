import { afterEach, beforeEach, expect, test } from "bun:test";
import { chromium } from "playwright";
import {
  browserHeaders,
  ctx,
  inviteInto,
  login,
  mock,
  setupBrowserMemberships,
} from "../../apps/engine/src/http/tests/memberships-fixtures.ts";
import { sampleWorkflow } from "../../apps/engine/src/onboarding/sample-workflow.ts";
import { stubWorkspaceAi } from "../../apps/engine/src/test-helpers/provider-http.ts";
import { recordSettingsWrites } from "./_helpers/settings-writes.ts";

setupBrowserMemberships();

const key = "fixture-hosted-workspace-key";
const firstAnswer = "The invited member can use the workspace AI.";
let transport: ReturnType<typeof stubWorkspaceAi>;
beforeEach(() => {
  transport = stubWorkspaceAi(key, firstAnswer);
});
afterEach(() => transport.restore());

test.each([
  { profile: "named", name: "Invited Person" },
  { profile: "unnamed", name: undefined },
])(
  "an invitee with a $profile profile reaches the first approved sample within three Cockpit screens",
  async ({ profile, name }) => {
    const owner = await login(`first-run-owner-${profile}`, {
      llm_provider: "anthropic",
      llm_api_key: key,
    });
    const auth = browserHeaders(owner);
    const request = (path: string, body?: unknown) =>
      fetch(ctx.baseUrl + path, {
        method: body === undefined ? "GET" : "POST",
        headers: auth,
        body: body === undefined ? undefined : JSON.stringify(body),
      });
    const created = await request("/v1/workflows", sampleWorkflow("tickets", "en"));
    expect(created.status).toBe(201);
    const workflow = await created.json();
    const base = `/v1/workflows/${workflow.id}`;
    const manifest = await (
      await request(
        `${base}/versions/${workflow.current_version_id}/authority-preview?environment=dev`,
      )
    ).json();
    expect(
      (
        await request(`${base}/execution-authorities`, {
          workflow_version_id: workflow.current_version_id,
          execution_environment: "dev",
          expected_manifest_digest: manifest.digest,
          ...manifest.suggested_bounds,
        })
      ).status,
    ).toBe(201);
    const subject = `first-run-invited-${profile}`;
    const email = `${subject}@example.test`;
    const invitation = await inviteInto(owner, email);
    mock.issueFor(
      { sub: subject, email, email_verified: true, ...(name ? { name } : {}) },
      {
        state: "",
        redirect_uri: `${ctx.baseUrl}/v1/identity/login/callback`,
      },
    );

    const endpoint = process.env.SUBKIT_TEST_BROWSER_WS;
    const browser = endpoint
      ? await chromium.connect(endpoint, { exposeNetwork: "<loopback>" })
      : await chromium.launch();
    const browserEvidence: string[] = [];
    try {
      const page = await browser.newPage();
      const settingsWrites = recordSettingsWrites(page);
      page.on("pageerror", (error) => browserEvidence.push(`pageerror: ${error.message}`));
      page.on("console", (message) => {
        if (message.type() === "error") browserEvidence.push(`console: ${message.text()}`);
      });
      page.on("requestfailed", (request) =>
        browserEvidence.push(
          `requestfailed: ${new URL(request.url()).pathname} ${request.failure()?.errorText ?? ""}`,
        ),
      );
      page.on("response", (response) => {
        const url = new URL(response.url());
        if (!url.pathname.startsWith("/cockpit/assets/")) return;
        const contentType = response.headers()["content-type"] ?? "";
        const wrongType =
          (url.pathname.endsWith(".js") && !contentType.includes("javascript")) ||
          (url.pathname.endsWith(".css") && !contentType.includes("text/css"));
        if (response.status() >= 400 || wrongType)
          browserEvidence.push(
            `asset: ${response.status()} ${contentType || "missing-content-type"} ${url.pathname}`,
          );
      });
      page.setDefaultTimeout(30_000);
      const screens: string[] = [];
      page.on("framenavigated", (frame) => {
        if (frame !== page.mainFrame()) return;
        const url = new URL(frame.url());
        if (url.origin !== ctx.baseUrl || !url.pathname.startsWith("/cockpit")) return;
        const path = url.pathname.replace(/\/$/, "");
        if (screens.at(-1) !== path) screens.push(path);
      });
      const inviteUrl = `${ctx.baseUrl}/cockpit/invite#${invitation.invite.plaintext_token}`;
      await page.goto(inviteUrl, { waitUntil: "domcontentloaded" });
      try {
        await page.getByTestId("invite-provider-0").waitFor();
      } catch (error) {
        const onlyNetworkChanged =
          browserEvidence.length > 0 &&
          browserEvidence.every(
            (entry) =>
              /^requestfailed: .* net::ERR_NETWORK_CHANGED$/.test(entry) ||
              entry === "console: Failed to load resource: net::ERR_NETWORK_CHANGED",
          );
        if (!onlyNetworkChanged) throw error;
        await page.reload({ waitUntil: "domcontentloaded" });
        await page.getByTestId("invite-provider-0").waitFor();
      }
      await page.getByTestId("invite-provider-0").click();
      if (!name) {
        await page.getByTestId("invite-name-input").fill("Chosen Name");
        await page.getByTestId("invite-join").click();
      }
      expect(await page.getByTestId("setup-skip").count()).toBe(0);
      await page.getByTestId("setup-sample").click();
      await page.getByTestId("setup-sample-result").getByText("DEMO-12").waitFor();
      const execution = page.waitForResponse(
        (r) => new URL(r.url()).pathname === "/v1/executions" && r.request().method() === "POST",
      );
      const chat = page.waitForResponse(
        (r) =>
          new URL(r.url()).pathname === "/v1/conversations" &&
          r.request().method() === "POST" &&
          Boolean(r.request().postDataJSON()?.execution_id),
      );
      await page.getByTestId("setup-sample-start").click();
      const result = await (await execution).json();
      expect(result).toMatchObject({ status: "succeeded", output: ["DEMO-12"] });
      const chatResponse = await chat;
      expect(chatResponse.status()).toBe(201);
      expect(chatResponse.request().postDataJSON()).toMatchObject({
        workflow_id: workflow.id,
        execution_id: result.execution_id,
      });
      await page.waitForURL(/\/cockpit\/chat\/[a-f0-9-]+$/);
      const chatPath = new URL(page.url()).pathname;
      const detail = await page.evaluate(
        async ({ path, tenantId }) => {
          const response = await fetch(path, { headers: { "x-subkit-tenant": tenantId } });
          return response.json();
        },
        {
          path: chatPath.replace("/cockpit/chat/", "/v1/conversations/"),
          tenantId: owner.payload.tenant_id,
        },
      );
      expect(detail).toMatchObject({
        conversation: { target_workflow_id: workflow.id },
        resume_summary: { focused_run: { execution_id: result.execution_id } },
      });
      await page.getByTestId("chat-composer-input").fill("Summarize this run.");
      await page.getByTestId("chat-composer-submit").click();
      await page.getByText(firstAnswer, { exact: true }).first().waitFor();
      const rootRedirectsToChatHome = ["/cockpit", "/cockpit/chat"];
      expect(screens).toEqual(["/cockpit/invite", ...rootRedirectsToChatHome, chatPath]);
      expect(settingsWrites).toEqual([]);
    } catch (error) {
      throw new Error(
        `${error instanceof Error ? error.message : String(error)}\nBrowser evidence:\n${browserEvidence.join("\n") || "none"}`,
      );
    } finally {
      await browser.close();
    }
  },
  240_000,
);
