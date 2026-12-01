import { expect, test } from "bun:test";
import { chromium } from "playwright";
import { createTestDb } from "../../apps/engine/src/db/tests/setup.ts";
import { buildDefaultRegistry, createApp } from "../../apps/engine/src/http/server.ts";
import { run } from "../../apps/engine/src/onboarding/bootstrap.ts";
import { startBootstrapTestRuntime } from "../../apps/engine/src/test-helpers/bootstrap-runtime.ts";

import { TEST_MASTER_KEY } from "../../apps/engine/src/test-helpers/determinism/env.ts";
import { recordSettingsWrites } from "./_helpers/settings-writes.ts";

test("a self-host owner opens the workspace and starter example before connecting AI", async () => {
  const tdb = await createTestDb("self-host-browser-keyless");
  const stopRuntime = await startBootstrapTestRuntime(tdb);
  const app = createApp({ db: tdb.db, registry: buildDefaultRegistry(tdb.db) });
  const server = Bun.serve({ hostname: "127.0.0.1", port: 0, fetch: app.fetch });
  const endpoint = process.env.SUBKIT_TEST_BROWSER_WS;
  try {
    let banner = "";
    await run(tdb.db, { stdout: { write: (line) => (banner += line) } });
    const link = banner.match(/https?:\/\/[^\s]+\/setup\?token=[a-f0-9]+/)?.[0];
    expect(link).toBeDefined();
    const setupLink = new URL(link!);
    const browser = endpoint
      ? await chromium.connect(endpoint, { exposeNetwork: "<loopback>" })
      : await chromium.launch();
    try {
      const page = await browser.newPage();
      page.setDefaultTimeout(30_000);
      const writes = recordSettingsWrites(page);
      await page.goto(new URL(setupLink.pathname + setupLink.search, server.url).href);
      await page.getByTestId("instance-setup-tenant").fill("Browser team");
      await page.getByTestId("instance-setup-email").fill("owner@example.test");
      await page.getByTestId("instance-setup-next").click();
      await page.getByTestId("instance-setup-password").waitFor();
      const password = "long local fixture password";
      await page.getByTestId("instance-setup-password").fill(password);
      await page.getByTestId("instance-setup-password-confirmation").fill(password);
      const backup = page.getByTestId("instance-setup-export-master-key");
      expect(await backup.isChecked()).toBe(false);
      await backup.check();
      const download = page.waitForEvent("download");
      const completed = page.waitForResponse(
        (response) => new URL(response.url()).pathname === "/v1/setup/browser",
      );
      await page.getByTestId("instance-setup-submit").click();
      expect((await completed).status()).toBe(200);
      const saved = await download;
      expect(saved.suggestedFilename()).toBe("master.key");
      const stream = await saved.createReadStream();
      if (!stream) throw new Error("Master key download was interrupted");
      const chunks: Buffer[] = [];
      for await (const chunk of stream) chunks.push(Buffer.from(chunk));
      expect(Buffer.concat(chunks).toString("utf8").trim() === TEST_MASTER_KEY).toBe(true);
      await page.getByTestId("setup-sample").click();
      await page.getByTestId("setup-sample-result").waitFor();
      expect(writes).toEqual([]);
      expect(await page.locator('input[name="apiKey"]').count()).toBe(0);
      const created = await page.evaluate(async () => {
        const bootstrap = (await fetch("/v1/cockpit/bootstrap").then((response) =>
          response.json(),
        )) as {
          csrf_token: string;
        };
        return fetch("/v1/cockpit/installations", {
          method: "POST",
          headers: {
            "content-type": "application/json",
            "x-subkit-csrf": bootstrap.csrf_token,
          },
          body: "{}",
        }).then((response) => response.json());
      });
      expect(created.id).toBeDefined();
      const current = await page.evaluate(() =>
        fetch("/v1/cockpit/installations").then((response) => response.json()),
      );
      const installation = current.installation as { id: string; manifest_url: string } | undefined;
      expect(installation?.id).toBe(created.id);
      expect(installation?.manifest_url).toBe(
        `/cockpit/i/${installation?.id}/manifest.webmanifest`,
      );
      const manifest = await page.request.get(new URL(installation!.manifest_url, server.url).href);
      expect(manifest.ok()).toBe(true);
      expect(((await manifest.json()) as { scope: string }).scope).toBe(
        `/cockpit/i/${installation!.id}/`,
      );
      const freshPage = page.context().waitForEvent("page");
      await page.evaluate(() => window.open("about:blank", "_blank"));
      const fresh = await freshPage;
      const bootstrap = fresh.waitForResponse(
        (response) =>
          new URL(response.url()).pathname ===
            `/cockpit/i/${installation!.id}/api/v1/cockpit/bootstrap` && response.status() === 200,
      );
      await fresh.goto(new URL(`/cockpit/i/${installation!.id}/chat`, server.url).href);
      await bootstrap;
      expect(new URL(fresh.url()).pathname).toBe(`/cockpit/i/${installation!.id}/chat`);
      await fresh.getByTestId("chat-composer-area").waitFor();
    } finally {
      await browser.close();
    }
  } finally {
    await server.stop();
    await stopRuntime();
    await tdb.cleanup();
  }
}, 240_000);
