import { createHash } from "node:crypto";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { chromium } from "playwright";

const [assetFolder, artifactFolder] = process.argv.slice(2);
if (!assetFolder || !artifactFolder) throw new Error("Supply the verified unpacked extension directory and an evidence directory.");
const extension = resolve(assetFolder);
const evidence = resolve(artifactFolder);
await mkdir(evidence, { recursive: true });
const manifest = JSON.parse(await readFile(join(extension, "manifest.json"), "utf8"));
const profile = await mkdtemp(join(tmpdir(), "subkit-clipper-profile-"));
const record = {
  manifest: { name: manifest.name, version: manifest.version, manifestVersion: manifest.manifest_version },
  worker: { detected: false },
  policy: {},
};
let context;
try {
  context = await chromium.launchPersistentContext(profile, {
    executablePath: process.env.QA_CHROMIUM_EXECUTABLE || "/usr/bin/chromium",
    headless: process.env.QA_HEADED !== "1",
    ignoreDefaultArgs: ["--disable-extensions"],
    args: ["--load-extension=" + extension],
  });
  const browser = context.browser();
  record.chromium = browser?.version() || null;
  const workerMatches = worker => worker.url().startsWith("chrome-extension://")
    && worker.url().endsWith("/" + manifest.background.service_worker);
  const worker = context.serviceWorkers().find(workerMatches)
    ?? await context.waitForEvent("serviceworker", { predicate: workerMatches, timeout: 10000 }).catch(error => {
      if (error.name !== "TimeoutError") throw error;
      return null;
    });
  record.worker.detected = Boolean(worker);

  const policy = await context.newPage();
  await policy.goto("chrome://policy/");
  const filter = policy.getByRole("searchbox").first();
  await filter.fill("ExtensionInstallBlocklist");
  const row = policy.locator("policy-row").filter({ hasText: "ExtensionInstallBlocklist" }).first();
  if (await row.isVisible()) {
    const data = await row.evaluate(element => element.shadowRoot?.textContent || element.textContent);
    record.policy.blocklistWildcard = /\[\s*"\*"\s*\]/.test(data);
    record.policy.mandatory = /Mandatory/i.test(data);
    record.policy.platform = /Platform/i.test(data);
    await row.screenshot({ path: join(evidence, "effective-extension-policy.png") });
  }

  const manager = await context.newPage();
  await manager.goto("chrome://extensions/");
  const matchingCard = manager.locator("extensions-item").filter({ hasText: manifest.name });
  record.extensionManagerCard = await matchingCard.count();
  record.developerModeVisible = await manager.locator("#devMode").isVisible();
  if (record.extensionManagerCard) {
    record.cardText = (await matchingCard.first().innerText()).trim();
  }
  record.status = record.worker.detected && record.extensionManagerCard ? "load-confirmed" : "load-unconfirmed";
} finally {
  await context?.close();
  await rm(profile, { recursive: true, force: true });
  record.profileRemoved = true;
  record.manifestSha256 = createHash("sha256").update(await readFile(join(extension, "manifest.json"))).digest("hex");
  await writeFile(join(evidence, "browser-preflight.json"), JSON.stringify(record, null, 2) + "\n");
}
