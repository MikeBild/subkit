import "../apps/cockpit/src/index.css";
import { withThemeByClassName } from "@storybook/addon-themes";
import type { Decorator, Preview } from "@storybook/react-vite";
import { type UiLang, UiProvider } from "@ui/lib/ui-context";
import { TooltipProvider } from "@ui/molecules/tooltip";
import { Workflow } from "lucide-react";

const withUi: Decorator = (Story, context) => {
  const lang = (context.globals.locale ?? "de") as UiLang;
  return (
    <UiProvider
      lang={lang}
      mark={Workflow}
      appName="SubKit"
      now={() => Date.parse("2026-12-05T09:00:00Z")}
    >
      <TooltipProvider>
        <div lang={lang} className="bg-background p-6 text-foreground">
          <Story />
        </div>
      </TooltipProvider>
    </UiProvider>
  );
};

const preview: Preview = {
  globalTypes: {
    locale: {
      description: "Language",
      toolbar: {
        icon: "globe",
        items: [
          { value: "de", title: "Deutsch" },
          { value: "en", title: "English" },
        ],
        dynamicTitle: true,
      },
    },
  },
  initialGlobals: { locale: "de" },
  decorators: [
    withUi,
    withThemeByClassName({ themes: { light: "", dark: "dark" }, defaultTheme: "light" }),
  ],
  parameters: {
    layout: "fullscreen",
    a11y: { test: "error" },
    controls: { expanded: true },
    viewport: {
      options: {
        phone: { name: "Phone 390", styles: { width: "390px", height: "844px" } },
        tablet: { name: "Tablet 768", styles: { width: "768px", height: "1024px" } },
        desktop: { name: "Desktop 1440", styles: { width: "1440px", height: "900px" } },
      },
    },
  },
  tags: ["autodocs"],
};

export default preview;
