import { expect, test } from "bun:test";
import { existsSync } from "node:fs";
import { chromium } from "playwright";

const { openSettingsPlace } = await import(
  new URL("../lib/cockpit-screens.mjs", import.meta.url).href
);

// As in the Cockpit: when an answer is complete, its chat writes its own address and so undoes a way
// to Settings taken before (`setChatPath` in apps/cockpit/src/features/chat/hooks/turn.ts).
const COCKPIT = `
  <button data-testid="nav-settings">Settings</button>
  <main><button data-testid="chat-composer-submit" aria-label="Stop"></button></main>
  <script>
    const main = document.querySelector("main");
    const composer = main.firstChild;
    document.querySelector("button").onclick = () => {
      if (composer.ariaLabel === "Stop") return;
      main.innerHTML = '<button data-testid="settings-area-nav-skills">Skills</button>';
      main.firstChild.onclick = () => { document.title = "skills"; };
    };
    setTimeout(() => { composer.ariaLabel = "Send message"; }, 500);
  </script>`;

test("bug #1799: the way to Settings waits until the open chat has its answer", async () => {
  const browser = await chromium.launch({
    executablePath: existsSync("/usr/bin/chromium")
      ? "/usr/bin/chromium"
      : chromium.executablePath(),
    args: ["--no-sandbox"],
  });
  try {
    const page = await browser.newPage();
    page.setDefaultTimeout(3000);
    await page.setContent(COCKPIT);
    await openSettingsPlace(page, "skills");
    expect(await page.title()).toBe("skills");
  } finally {
    await browser.close();
  }
}, 30_000);
