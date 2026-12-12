import { mkdirSync, writeFileSync } from "node:fs";
import { chromium, type FullConfig } from "@playwright/test";
import {
  Engine,
  evidenceDir,
  fixturePath,
  type JourneyFixture,
  runtimeDir,
  storagePath,
} from "./engine.ts";

interface Bootstrap {
  readonly api_key: string;
  readonly user_id: string;
}

async function adminOf(base: string): Promise<{ key: string; userId: string }> {
  const existing = process.env.QA_ADMIN_KEY;
  if (existing) {
    const users = await new Engine(base, existing).get<{
      items: { id: string; role: string; status: string; email: string | null }[];
    }>("/v1/identity/users");
    const wanted = process.env.QA_PERSON_EMAIL;
    const person = users.items.find((user) =>
      wanted ? user.email === wanted : user.role === "admin" && user.status === "active",
    );
    if (!person) throw new Error("No active admin person to sign in as; set QA_PERSON_EMAIL");
    return { key: existing, userId: person.id };
  }
  const token = process.env.SUBKIT_BOOTSTRAP_KEY;
  if (!token) throw new Error("Set SUBKIT_BOOTSTRAP_KEY for a fresh engine or QA_ADMIN_KEY");
  const boot = await new Engine(base, null).post<Bootstrap>(
    "/v1/bootstrap/complete",
    {
      token,
      admin_email: "chat-first-reviewer@subkit-qa.example",
      tenant_name: "Chat-first journeys",
      llm_provider: "mock",
      llm_api_key: "mock",
    },
    200,
  );
  return { key: boot.api_key, userId: boot.user_id };
}

async function connectorFor(engine: Engine): Promise<string> {
  const listed = await engine.get<{ items: { id: string; slug: string }[] }>("/v1/connectors");
  const existing = listed.items.find((item) => item.slug === "chat-first-users");
  if (existing) return existing.id;
  const created = await engine.post<{ id: string }>(
    "/v1/connectors",
    {
      name: "Chat-first users API",
      slug: "chat-first-users",
      driver: "http",
      base_url: "https://jsonplaceholder.typicode.com",
      environment: "dev",
      auth_type: "none",
    },
    201,
  );
  return created.id;
}

export default async function setup(config: FullConfig): Promise<void> {
  const base = process.env.QA_BASE;
  if (!base) throw new Error("QA_BASE is required");
  mkdirSync(runtimeDir(), { recursive: true, mode: 0o700 });
  mkdirSync(evidenceDir(), { recursive: true });
  const admin = await adminOf(base);
  const engine = new Engine(base, admin.key);
  const personKey = (name: string) =>
    engine
      .post<{ plaintext_key: string }>(
        "/v1/identity/api-keys",
        {
          owner_kind: "user",
          owner_id: admin.userId,
          name,
          expires_at: new Date(Date.now() + 60 * 60_000).toISOString(),
        },
        201,
      )
      .then((key) => key.plaintext_key);
  const browserKey = await personKey("Chat-first journey browser");
  const readerKey = await personKey("Chat-first journey readback");
  await new Engine(base, readerKey).put("/v1/identity/me/setup", { ask_before_writing: true });
  await new Engine(base, readerKey)
    .call(
      "POST",
      "/v1/conversations",
      { initial_message: "Warm-up before the chat-first journeys" },
      undefined,
      300_000,
    )
    .catch((error: unknown) => console.warn(`Warm-up turn failed: ${String(error)}`));
  const connector = await connectorFor(engine);
  const fixture: JourneyFixture = {
    base,
    adminKey: admin.key,
    browserKey,
    personKey: readerKey,
    userId: admin.userId,
    connectorId: connector,
  };
  writeFileSync(fixturePath(), JSON.stringify(fixture), { mode: 0o600 });
  const use = config.projects[0]?.use ?? {};
  const browser = await chromium.launch();
  try {
    const context = await browser.newContext({
      locale: use.locale ?? "de-DE",
      viewport: use.viewport ?? { width: 1440, height: 960 },
    });
    const page = await context.newPage();
    const provider = page.getByTestId("auth-provider-api-key");
    for (let attempt = 1; ; attempt += 1) {
      const loaded = await page
        .goto(base, { waitUntil: "domcontentloaded", timeout: 60_000 })
        .then(() => true)
        .catch(() => false);
      const shown =
        loaded &&
        (await provider
          .waitFor({ state: "visible", timeout: 20_000 })
          .then(() => true)
          .catch(() => false));
      if (shown) break;
      if (attempt === 4) throw new Error("The sign-in page did not render; see the engine log");
      await page.waitForTimeout(20_000);
    }
    await provider.click();
    const input = page.locator('input[name="api_key"]');
    await input.fill(fixture.browserKey);
    await input.locator("xpath=ancestor::form").locator('button[type="submit"]').click();
    await input.waitFor({ state: "hidden", timeout: 30_000 });
    const skip = page.getByTestId("setup-skip");
    if (await skip.isVisible().catch(() => false)) await skip.click();
    await context.storageState({ path: storagePath() });
    await context.close();
  } finally {
    await browser.close();
  }
}
