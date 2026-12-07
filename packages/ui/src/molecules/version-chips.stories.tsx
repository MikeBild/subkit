import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect } from "storybook/test";
import { moleculesBSamples } from "../i18n/samples/molecules-b";
import { VersionChips } from "./version-chips";

const s = moleculesBSamples.de.versions;

const meta = {
  title: "Molecules/VersionChips",
  component: VersionChips,
  tags: ["visual"],
  args: {
    chips: [
      { text: s.live, tone: "success" },
      { text: s.draft, tone: "warning" },
    ],
  },
} satisfies Meta<typeof VersionChips>;

export default meta;
type Story = StoryObj<typeof meta>;

export const LiveAndDraft: Story = {};

export const Single: Story = { args: { chips: [{ text: s.live, tone: "success" }] } };

export const Many: Story = {
  parameters: { a11y: { test: "todo" } },
  args: {
    chips: [
      { text: s.live, tone: "success" },
      { text: s.draft, tone: "warning" },
      { text: s.previous, tone: "neutral" },
      { text: "v2", tone: "neutral" },
      { text: "v1", tone: "info" },
    ],
  },
};

export const Empty: Story = {
  args: { chips: [] },
  play: async ({ canvasElement }) => {
    await expect(canvasElement.querySelector(".inline-flex")).toBeNull();
  },
};
