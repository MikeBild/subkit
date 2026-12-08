import { fileURLToPath } from "node:url";
import type { Page } from "playwright";
import { createServer } from "vite";

// Use Cockpit's actual Vite plugins, CSS entry, imports and Tailwind source scanning.
export async function cockpitCss(): Promise<string> {
  const server = await createServer({
    configFile: fileURLToPath(new URL("../../../../apps/cockpit/vite.config.ts", import.meta.url)),
    server: { middlewareMode: true },
    logLevel: "error",
  });
  try {
    const result = await server.transformRequest("/src/index.css?direct");
    if (!result) throw new Error("Cockpit stylesheet was not compiled");
    return result.code;
  } finally {
    await server.close();
  }
}

export async function styledContent(page: Page, html: string, css: string) {
  await page.setContent(html);
  await page.addStyleTag({ content: css });
}
