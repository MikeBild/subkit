import { writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import tailwind from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { build, type Plugin } from "vite";

export function executionResultApp(root: string, alias: Record<string, string>): Plugin {
  return {
    name: "subkit-mcp-execution-result",
    apply: "build",
    async closeBundle() {
      const built = await build({
        configFile: false,
        define: { "process.env.NODE_ENV": JSON.stringify("production") },
        root,
        publicDir: false,
        resolve: { alias },
        plugins: [react(), tailwind()],
        build: {
          write: false,
          target: "es2022",
          assetsInlineLimit: Number.MAX_SAFE_INTEGER,
          lib: {
            entry: resolve(root, "src/mcp-execution-result.tsx"),
            formats: ["iife"],
            name: "SubKitResult",
          },
          cssCodeSplit: false,
        },
      });
      const output = Array.isArray(built) ? built[0] : built;
      if (!output || !("output" in output)) throw new Error("Missing MCP App bundle");
      const js = output.output.find((file) => file.type === "chunk");
      const css = output.output.find(
        (file) => file.type === "asset" && file.fileName.endsWith(".css"),
      );
      if (!js || css?.type !== "asset") throw new Error("Missing MCP App script or stylesheet");
      const html =
        '<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>SubKit</title><style>' +
        String(css.source)
          // Our MCP host blocks fonts (font-src 'none'), so inlined faces are dead weight.
          .replace(/@font-face\s*\{[^}]*\}/g, "")
          .replace(/<\/style/gi, "<\\/style") +
        '</style></head><body><main id="result"></main><script>' +
        js.code.replace(/<\/script/gi, "<\\/script") +
        "</script></body></html>";
      await writeFile(resolve(root, "../../assets/cockpit/mcp-execution-result.html"), html);
    },
  };
}
