import { expect, test } from "bun:test";
import { chromium } from "playwright";
import { createTestDb } from "../../apps/engine/src/db/tests/setup.ts";
import { buildDefaultRegistry, createApp } from "../../apps/engine/src/http/server.ts";
import { run } from "../../apps/engine/src/onboarding/bootstrap.ts";
import { startBootstrapTestRuntime } from "../../apps/engine/src/test-helpers/bootstrap-runtime.ts";
import { TEST_MASTER_KEY } from "../../apps/engine/src/test-helpers/determinism/env.ts";
import {
  anthropicAnswer,
  anthropicRefusal,
  anthropicStreamAnswer,
  stubWorkspaceAi,
} from "../../apps/engine/src/test-helpers/provider-http.ts";
import { recordSettingsWrites } from "./_helpers/settings-writes.ts";

test.each([{ mode: "direct" }, { mode: "gateway" }])(
  "a self-host owner corrects the $mode key and opens the first chat",
  async ({ mode }) => {
    const tdb = await createTestDb("self-host-browser-setup");
    const stopRuntime = await startBootstrapTestRuntime(tdb);
    const app = createApp({ db: tdb.db, registry: buildDefaultRegistry(tdb.db) });
    const server = Bun.serve({ hostname: "127.0.0.1", port: 0, fetch: app.fetch });
    const endpoint = process.env.SUBKIT_TEST_BROWSER_WS;
    const firstAnswer = "The configured provider answered this first chat.";
    const provider = stubWorkspaceAi("fixture-working-key", firstAnswer);
    const gatewayCalls: { path: string; key: string | null; model: string }[] = [];
    const gateway =
      mode === "gateway"
        ? Bun.serve({
            hostname: "127.0.0.1",
            port: 0,
            async fetch(request) {
              const path = new URL(request.url).pathname;
              const key = request.headers.get("x-api-key");
              if (request.method === "GET" && path === "/llm/v1/models") {
                return key === "fixture-working-key"
                  ? Response.json({ data: [{ id: "fixture-model" }] })
                  : anthropicRefusal(401, "authentication_error");
              }
              const { model, stream } = await request.json();
              gatewayCalls.push({ path, key, model });
              if (path !== "/llm/v1/messages") return new Response(null, { status: 404 });
              if (key !== "fixture-working-key")
                return anthropicRefusal(401, "authentication_error");
              return stream ? anthropicStreamAnswer(model, firstAnswer) : anthropicAnswer(model);
            },
          })
        : null;
    try {
      let banner = "";
      await run(tdb.db, {
        stdout: {
          write: (line) => {
            banner += line;
          },
        },
      });
      const link = banner.match(/https?:\/\/[^\s]+\/setup\?token=[a-f0-9]+/)?.[0];
      expect(link).toBeDefined();
      const setupLink = new URL(link!);
      const browser = endpoint
        ? await chromium.connect(endpoint, { exposeNetwork: "<loopback>" })
        : await chromium.launch();
      try {
        const page = await browser.newPage();
        page.setDefaultTimeout(30_000);
        const settingsWrites = recordSettingsWrites(page);
        await page.goto(new URL(setupLink.pathname + setupLink.search, server.url).href);
        await page.getByTestId("instance-setup-tenant").fill("Browser team");
        expect(new URL(page.url()).hash).toBe("");
        await page.getByTestId("instance-setup-email").fill("owner@example.test");
        await page.getByTestId("instance-setup-next").click();
        const providerIcons = page.locator('img[src*="provider-icons/"]');
        await providerIcons.first().waitFor();
        expect(await providerIcons.count()).toBe(4);
        await providerIcons.evaluateAll((icons) =>
          Promise.all(icons.map((icon) => (icon as HTMLImageElement).decode())),
        );
        expect(
          await providerIcons.evaluateAll((icons) =>
            icons.every(
              (icon) =>
                icon instanceof HTMLImageElement &&
                icon.complete &&
                icon.naturalWidth > 0 &&
                new URL(icon.src).pathname.startsWith("/cockpit/provider-icons/"),
            ),
          ),
        ).toBe(true);
        async function configure(key: string) {
          if (await page.locator('input[name="apiKey"]').count()) {
            if (gateway) {
              expect(await page.locator('input[name="baseUrl"]').inputValue()).toBe(
                new URL("/llm/v1", gateway.url).href,
              );
              expect(await page.locator("#ai-provider-protocol").inputValue()).toBe(
                "anthropic_compatible",
              );
            }
          } else if (gateway) {
            await page.locator('button[data-provider-id="other-openai"]').click();
            await page.locator("#ai-provider-protocol").selectOption("anthropic_compatible");
            await page.locator('input[name="baseUrl"]').fill(new URL("/llm/v1", gateway.url).href);
          } else {
            await page.getByRole("button", { name: "Anthropic", exact: true }).click();
          }
          expect(await page.locator('input[name="model"]:visible').count()).toBe(0);
          await page.locator('input[name="apiKey"]').fill(key);
          await page.locator('form button[type="submit"]').click();
        }
        await configure("fixture-refused-key");
        const password = "long local fixture password";
        await page.getByTestId("instance-setup-password").fill(password);
        await page.getByTestId("instance-setup-password-confirmation").fill(password);
        const submit = async () => {
          const response = page.waitForResponse(
            (r) => new URL(r.url()).pathname === "/v1/setup/browser",
          );
          await page.getByTestId("instance-setup-submit").click();
          return response;
        };
        expect((await submit()).status()).toBe(422);
        await page.getByTestId("ai-provider-api-key").waitFor();
        expect(await page.getByTestId("ai-provider-api-key").inputValue()).toBe(
          "fixture-refused-key",
        );
        await configure("fixture-working-key");
        const backup = page.getByTestId("instance-setup-export-master-key");
        expect(await backup.isChecked()).toBe(false);
        await backup.check();
        const download = page.waitForEvent("download");
        const completed = await submit();
        expect(completed.status()).toBe(200);
        const saved = await download;
        expect(saved.suggestedFilename()).toBe("master.key");
        const stream = await saved.createReadStream();
        if (!stream) throw new Error("Master key download was interrupted");
        const chunks: Buffer[] = [];
        for await (const chunk of stream) chunks.push(Buffer.from(chunk));
        expect(Buffer.concat(chunks).toString("utf8").trim() === TEST_MASTER_KEY).toBe(true);
        await page.getByTestId("setup-job-tickets").waitFor();
        expect(
          gateway
            ? gatewayCalls.map((call) => call.key)
            : provider.calls.map((call) => call.headers["x-api-key"]),
        ).toEqual(
          gateway ? ["fixture-working-key"] : ["fixture-refused-key", "fixture-working-key"],
        );
        const skipped = page.waitForResponse(
          (r) => r.request().method() !== "GET" && r.url().includes("/v1/identity/me/setup"),
        );
        await page.getByTestId("setup-skip").click();
        expect((await skipped).ok()).toBe(true);
        await page.goto(new URL("/cockpit/chat", server.url).href);
        await page.getByTestId("chat-composer-input").fill("Say hello.");
        const conversation = page.waitForResponse(
          (response) =>
            response.request().method() === "GET" &&
            /^\/v1\/conversations\/[^/]+$/.test(new URL(response.url()).pathname),
        );
        await page.getByTestId("chat-composer-submit").click();
        await page.getByText(firstAnswer, { exact: true }).first().waitFor();
        const detail = await conversation;
        expect(detail.status()).toBe(200);
        await detail.finished();
        if (gateway) {
          expect(provider.calls).toEqual([]);
          expect(gatewayCalls.at(-1)).toEqual({
            path: "/llm/v1/messages",
            key: "fixture-working-key",
            model: "fixture-model",
          });
        }
        expect(settingsWrites).toEqual([]);
      } finally {
        await browser.close();
      }
    } finally {
      provider.restore();
      await gateway?.stop(true);
      await server.stop();
      await stopRuntime();
      await tdb.cleanup();
    }
  },
  240_000,
);
