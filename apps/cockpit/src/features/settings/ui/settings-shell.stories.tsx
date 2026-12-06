import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, fn, userEvent, within } from "storybook/test";
import { withI18n } from "@/lib/story-i18n";
import { visibleSettingsNav } from "../model/settings-nav";
import { SettingsNavFrame } from "./settings-shell";

const admin = visibleSettingsNav(
  {
    permissions: [
      "settings:write:global",
      "settings:read",
      "identity:read",
      "stats:read",
      "notification:read",
      "connector:read",
      "knowledge:read",
      "file:read",
      "skill:read",
      "api_key:read",
    ],
    origin: "self_hosted",
    isOwner: true,
  },
  false,
);

const meta = {
  title: "Features/Settings/SettingsNavFrame",
  component: SettingsNavFrame,
  decorators: [withI18n],
  args: {
    active: "ai",
    groups: admin,
    expert: true,
    drafted: new Set(["profile"] as const),
    attention: new Set(["ai"] as const),
    onNavigate: fn(),
    children: <p className="text-sm text-muted-foreground">KI & Modelle</p>,
  },
} satisfies Meta<typeof SettingsNavFrame>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Admin: Story = {
  tags: ["visual"],
  play: async ({ canvasElement, args }) => {
    const canvas = within(canvasElement);
    const nav = canvas.getByTestId("settings-area-nav");
    await expect(within(nav).getAllByRole("listitem")).toHaveLength(20);
    await userEvent.click(canvas.getByTestId("settings-area-nav-connectors"));
    await expect(args.onNavigate).toHaveBeenCalledWith("/connectors");
  },
};

export const Member: Story = {
  tags: ["visual"],
  args: {
    active: "profile",
    expert: false,
    groups: visibleSettingsNav({ permissions: [], origin: "self_service", isOwner: false }),
  },
};

export const Phone: Story = {
  tags: ["visual"],
  globals: { viewport: { value: "phone", isRotated: false } },
};
