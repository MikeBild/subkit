import { mkdir } from "node:fs/promises";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";

const root = fileURLToPath(new URL("..", import.meta.url));
const output = join(root, ".github", "readme");

const buttons = [
  ["mac", "Download for Mac", "⌘"],
  ["windows", "Download for Windows", "⊞"],
  ["cloud", "Sign up for SubKit Cloud", "☁"],
  ["selfhost", "Self-host with Docker", "◇"],
  ["telegram", "Chat on Telegram", ""],
  ["hostinger", "Deploy on Hostinger", ""],
  ["chrome", "Add to Chrome", "◉"],
] as const;

const headings = [
  ["approval", "IN YOUR WORDS, ON YOUR APPROVAL", "CONTROL"],
  ["recurring", "HAND OVER THE RECURRING ONES", "WORKFLOWS"],
  ["knowledge", "YOUR TEAM’S SECOND BRAIN", "KNOWLEDGE"],
  ["desktop", "WORKS ON YOUR COMPUTER", "DESKTOP"],
  ["anywhere", "REACH IT FROM ANYWHERE", "EVERYWHERE"],
  ["models", "EVERY MODEL, ALSO LOCAL", "AI ACCESS"],
  ["setup", "UP AND RUNNING IN MINUTES", "SETUP"],
  ["vault", "ONE VAULT FOR EVERY SECRET", "VAULT"],
  ["boundaries", "YOUR ENGINE. YOUR MODEL. YOUR BOUNDARIES.", "CONTROL"],
  ["engine", "INSIDE THE ENGINE", "ARCHITECTURE"],
  ["proven", "PROVEN BY TESTS, NOT BY PROMISES", "QUALITY"],
  ["answers", "PLAIN ANSWERS", "FAQ"],
  ["run", "RUN SUBKIT", "GET STARTED"],
] as const;

function documentFor(theme: "light" | "dark"): string {
  const dark = theme === "dark";
  const foreground = dark ? "#f8fafc" : "#141414";
  return `<!doctype html>
<html><head><meta charset="utf-8"><style>
  :root { color: ${foreground}; font-family: "Instrument Sans", "Schibsted Grotesk", -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif; }
  * { box-sizing: border-box; }
  body { margin: 0; background: transparent; }
  .button { width: 520px; height: 112px; border-radius: 28px; background: ${dark ? "#f2f4f8" : "#171717"}; color: ${dark ? "#141414" : "#f8fafc"}; display: flex; align-items: center; justify-content: center; gap: 22px; font-size: 34px; font-weight: 800; letter-spacing: -1.1px; white-space: nowrap; }
  .button .icon { color: #8cabff; font-family: "Schibsted Grotesk", sans-serif; font-size: 48px; line-height: 1; font-weight: 600; transform: translateY(-1px); }
  .heading { width: 2200px; height: 234px; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 22px; text-align: center; }
  .kicker { color: ${dark ? "#a9bfff" : "#526bba"}; font-size: 18px; font-weight: 800; letter-spacing: 7px; line-height: 1; }
  .title { color: ${foreground}; font-family: "Schibsted Grotesk", "Instrument Sans", sans-serif; font-size: 76px; font-weight: 800; letter-spacing: -3.4px; line-height: .96; white-space: nowrap; }
  .accent { color: #1e4fd6; }
</style></head><body></body></html>`;
}

function accent(title: string): string {
  const parts = title.split(" ");
  const last = parts.pop();
  return `${parts.join(" ")} <span class="accent">${last}</span>`;
}

async function render(): Promise<void> {
  await mkdir(output, { recursive: true });
  const browser = await chromium.launch({
    headless: true,
    executablePath: process.env.README_ASSETS_CHROMIUM_PATH,
  });
  try {
    for (const [name, label, icon] of buttons) {
      for (const theme of ["light", "dark"] as const) {
        const page = await browser.newPage({
          viewport: { width: 520, height: 112 },
          deviceScaleFactor: 1,
        });
        await page.setContent(documentFor(theme));
        await page.evaluate(
          (body) => {
            document.body.innerHTML = body;
          },
          `<div class="button">${icon ? `<span class="icon">${icon}</span>` : ""}<span>${label}</span></div>`,
        );
        await page.screenshot({
          path: join(output, `button-${name}${theme === "dark" ? "-dark" : ""}.webp`),
          type: "webp",
          quality: 92,
          omitBackground: true,
        });
        await page.close();
      }
    }
    for (const [name, title, kicker] of headings) {
      for (const theme of ["light", "dark"] as const) {
        const page = await browser.newPage({
          viewport: { width: 2200, height: 234 },
          deviceScaleFactor: 1,
        });
        await page.setContent(documentFor(theme));
        await page.evaluate(
          (body) => {
            document.body.innerHTML = body;
          },
          `<div class="heading"><div class="kicker">${kicker}</div><div class="title">${accent(title)}</div></div>`,
        );
        await page.screenshot({
          path: join(output, `heading-${name}${theme === "dark" ? "-dark" : ""}.webp`),
          type: "webp",
          quality: 92,
          omitBackground: true,
        });
        await page.close();
      }
    }
  } finally {
    await browser.close();
  }
}

if (import.meta.main) await render();

export { buttons, headings, render };
