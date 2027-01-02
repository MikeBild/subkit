import { expect, test } from "bun:test";
import { existsSync } from "node:fs";
import { chromium, type Page } from "playwright";

const { openRunStep, openSettingsPlace, sendMessage } = await import(
  new URL("../lib/cockpit-screens.mjs", import.meta.url).href
);

// As in the Cockpit up to v14.21.0: when an answer is complete, its chat writes its own address and so
// undoes a way to Settings taken before (`setChatPath` in apps/cockpit/src/features/chat/hooks/turn.ts).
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

// As in the Cockpit: one button sends a message and, while an answer is running, stops the chat. The
// Engine saves an answer before the chat has finished it (apps/cockpit/src/features/chat/ui/composer.tsx).
const ANSWERING_CHAT = `
  <textarea data-testid="chat-composer-input"></textarea>
  <button data-testid="chat-composer-submit" aria-label="Stop"></button>
  <script>
    const composer = document.querySelector("button");
    composer.onclick = () => {
      const sent = document.querySelector("textarea").value;
      document.title = composer.ariaLabel === "Stop" ? "stopped the chat" : "sent " + sent;
    };
    setTimeout(() => { composer.ariaLabel = "Send message"; }, 500);
  </script>`;

// As in the Cockpit: the steps of a run are mounted only while their section is open
// (RunSteps in apps/cockpit/src/features/runs/ui/run-page-parts.tsx).
const runPage = (open: boolean) => `
  <button data-testid="run-detail-steps-toggle" aria-expanded="${open}">Steps</button>
  <div></div>
  <script>
    const toggle = document.querySelector("button");
    const draw = () => {
      const open = toggle.ariaExpanded === "true";
      toggle.nextElementSibling.innerHTML = open ? '<button data-testid="run-detail-step-0">SQL</button>' : "";
      if (open) toggle.nextElementSibling.firstChild.onclick = () => { document.title = "step"; };
    };
    toggle.onclick = () => { toggle.ariaExpanded = String(toggle.ariaExpanded !== "true"); draw(); };
    draw();
  </script>`;

async function titleAfter(content: string, way: (page: Page) => Promise<void>): Promise<string> {
  const browser = await chromium.launch({
    executablePath: existsSync("/usr/bin/chromium")
      ? "/usr/bin/chromium"
      : chromium.executablePath(),
    args: ["--no-sandbox"],
  });
  try {
    const page = await browser.newPage();
    page.setDefaultTimeout(3000);
    await page.setContent(content);
    await way(page);
    return await page.title();
  } finally {
    await browser.close();
  }
}

test("bug #1799: the way to Settings waits until the open chat has its answer", async () => {
  expect(await titleAfter(COCKPIT, (page) => openSettingsPlace(page, "skills"))).toBe("skills");
}, 30_000);

test("bug #1799: a follow-up message is sent after the answer and does not stop the chat", async () => {
  expect(await titleAfter(ANSWERING_CHAT, (page) => sendMessage(page, "the green gate"))).toBe(
    "sent the green gate",
  );
}, 30_000);

for (const open of [false, true])
  test(`bug #1799: a run step opens when its section starts ${open ? "open" : "closed"}`, async () => {
    expect(await titleAfter(runPage(open), (page) => openRunStep(page, 0))).toBe("step");
  }, 30_000);
