import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, fn, userEvent, within } from "storybook/test";
import { withI18n } from "@/lib/story-i18n";
import { ConnectorSettingsView } from "./connector-settings-panel";

const meta = {
  title: "Features/Connectors/ConnectorSettingsView",
  component: ConnectorSettingsView,
  decorators: [withI18n],
  args: {
    href: "/settings?section=connectors",
    onChange: fn(),
    items: [
      { path: "connectors.http.max_response_bytes", value: 10_485_760 },
      { path: "connectors.web_scraper.runtime.respect_robots", value: true },
      { path: "connectors.mcp.remote_tool_call_timeout_ms", value: 30_000 },
    ],
  },
} satisfies Meta<typeof ConnectorSettingsView>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {
  play: async ({ canvasElement, args }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getAllByTestId(/^connector-setting-/)).toHaveLength(3);
    await userEvent.click(canvas.getByTestId("connector-settings-change"));
    await expect(args.onChange).toHaveBeenCalled();
  },
};

export const Hidden: Story = {
  args: { items: [] },
  play: async ({ canvasElement }) => {
    await expect(canvasElement.querySelector('[data-slot="settings-section"]')).toBeNull();
  },
};
