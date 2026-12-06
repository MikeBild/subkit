import { fileURLToPath } from "node:url";
import type { StorybookConfig } from "@storybook/react-vite";
import tailwind from "@tailwindcss/vite";
import { mergeConfig } from "vite";

const at = (path: string) => fileURLToPath(new URL(path, import.meta.url));

const config: StorybookConfig = {
  framework: { name: "@storybook/react-vite", options: {} },
  core: { disableTelemetry: true },
  stories: [
    "../packages/ui/src/**/*.stories.@(ts|tsx)",
    "../apps/cockpit/src/**/*.stories.@(ts|tsx)",
    "../packages/chat-catalog/src/**/*.stories.@(ts|tsx)",
    "../apps/desktop/src/**/*.stories.@(ts|tsx)",
  ],
  addons: [
    "@storybook/addon-docs",
    "@storybook/addon-a11y",
    "@storybook/addon-themes",
    "@storybook/addon-vitest",
    "@storybook/addon-mcp",
  ],
  typescript: { reactDocgen: "react-docgen-typescript" },
  viteFinal: (base) =>
    mergeConfig(base, {
      plugins: [tailwind()],
      resolve: {
        alias: {
          "@": at("../apps/cockpit/src"),
          "@ui": at("../packages/ui/src"),
          "@shared": at("../packages/shared/src"),
          "@catalog": at("../packages/chat-catalog/src"),
          "@cli-core": at("../packages/cli-core/src"),
          "@engine/http/llms": at("../apps/engine/src/http/llms"),
        },
      },
    }),
};

export default config;
