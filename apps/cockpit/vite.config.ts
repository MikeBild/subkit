import { fileURLToPath } from "node:url";
import tailwind from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig, type Plugin } from "vite";
import { executionResultApp } from "./mcp-app-build.ts";

const API_ORIGIN = process.env.SUBKIT_DEV_ORIGIN ?? "http://127.0.0.1:3000";
const root = fileURLToPath(new URL(".", import.meta.url));

function bareBase(): Plugin {
  const rewrite = (req: { url?: string }, _res: unknown, next: () => void) => {
    if (req.url === "/cockpit" || req.url?.startsWith("/cockpit?"))
      req.url = `/cockpit/${req.url.slice("/cockpit".length)}`;
    next();
  };
  return {
    name: "subkit-cockpit-bare-base",
    configureServer(server) {
      server.middlewares.use(rewrite);
    },
    configurePreviewServer(server) {
      server.middlewares.use(rewrite);
    },
  };
}

const alias = {
  "@": fileURLToPath(new URL("./src", import.meta.url)),
  "@ui": fileURLToPath(new URL("../../packages/ui/src", import.meta.url)),
  "@shared": fileURLToPath(new URL("../../packages/shared/src", import.meta.url)),
  "@catalog": fileURLToPath(new URL("../../packages/chat-catalog/src", import.meta.url)),
  "@cli-core": fileURLToPath(new URL("../../packages/cli-core/src", import.meta.url)),
  "@engine/http/llms": fileURLToPath(new URL("../engine/src/http/llms", import.meta.url)),
};

export default defineConfig({
  root,
  base: "/cockpit/",
  plugins: [react(), tailwind(), bareBase(), executionResultApp(root, alias)],
  resolve: {
    alias,
  },
  server: {
    port: 3010,
    proxy: Object.fromEntries(
      ["/v1", "/openapi.json", "/metrics", "/docs-images"].map((path) => [
        path,
        { target: API_ORIGIN, changeOrigin: true },
      ]),
    ),
  },
  build: {
    outDir: "../../assets/cockpit",
    emptyOutDir: true,
    target: "es2022",
    rolldownOptions: {
      output: {
        strictExecutionOrder: true,
        codeSplitting: {
          maxSize: 550_000,
          groups: [
            {
              name: "react",
              test: /node_modules\/(?:react(?:-dom)?|scheduler)\//,
              maxSize: 1_200_000,
              priority: 3,
            },
            {
              name: "tanstack",
              test: /node_modules\/@tanstack\//,
              maxSize: 1_200_000,
              priority: 2,
            },
            { name: "vendor", test: /node_modules\//, maxSize: 1_200_000, priority: 1 },
            { name: "translations", test: /\/i18n\//, maxSize: 480_000, priority: 2 },
            { name: "cockpit", maxSize: 850_000, test: /\/(?:apps|packages)\// },
          ],
        },
      },
    },
  },
});
