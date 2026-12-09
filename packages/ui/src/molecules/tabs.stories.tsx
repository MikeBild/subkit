import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, fn, userEvent, within } from "storybook/test";
import { moleculesBSamples } from "../i18n/samples/molecules-b";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "./tabs";

const s = moleculesBSamples.de.tabs;

const meta = {
  title: "Molecules/Tabs",
  component: Tabs,
  args: { defaultValue: "overview", onValueChange: fn() },
  argTypes: { orientation: { control: "inline-radio", options: ["horizontal", "vertical"] } },
  parameters: { a11y: { test: "todo" } },
  render: (args) => (
    <Tabs {...args}>
      <TabsList aria-label={s.overview}>
        <TabsTrigger value="overview">{s.overview}</TabsTrigger>
        <TabsTrigger value="runs">{s.runs}</TabsTrigger>
        <TabsTrigger value="settings">{s.settings}</TabsTrigger>
      </TabsList>
      <TabsContent value="overview">{s.overviewBody}</TabsContent>
      <TabsContent value="runs">{s.runsBody}</TabsContent>
      <TabsContent value="settings">{s.settingsBody}</TabsContent>
    </Tabs>
  ),
} satisfies Meta<typeof Tabs>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {};

export const ClickSwitches: Story = {
  play: async ({ args, canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.click(canvas.getByRole("tab", { name: s.runs }));
    await expect(args.onValueChange).toHaveBeenCalledWith("runs");
    await expect(canvas.getByRole("tabpanel")).toHaveTextContent(s.runsBody);
  },
};

export const ArrowKeys: Story = {
  play: async ({ args, canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.tab();
    await expect(canvas.getByRole("tab", { name: s.overview })).toHaveFocus();
    await userEvent.keyboard("{ArrowRight}");
    const runs = canvas.getByRole("tab", { name: s.runs });
    await expect(runs).toHaveFocus();
    await expect(runs).toHaveAttribute("aria-selected", "true");
    await userEvent.keyboard("{End}");
    await expect(canvas.getByRole("tab", { name: s.settings })).toHaveFocus();
    await userEvent.keyboard("{ArrowRight}");
    await expect(canvas.getByRole("tab", { name: s.overview })).toHaveFocus();
    await expect(args.onValueChange).toHaveBeenLastCalledWith("overview");
  },
};

export const WithDisabledTab: Story = {
  render: (args) => (
    <Tabs {...args}>
      <TabsList aria-label={s.overview}>
        <TabsTrigger value="overview">{s.overview}</TabsTrigger>
        <TabsTrigger value="versions" disabled>
          {s.disabled}
        </TabsTrigger>
        <TabsTrigger value="runs">{s.runs}</TabsTrigger>
      </TabsList>
      <TabsContent value="overview">{s.overviewBody}</TabsContent>
      <TabsContent value="runs">{s.runsBody}</TabsContent>
    </Tabs>
  ),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.tab();
    await userEvent.keyboard("{ArrowRight}");
    await expect(canvas.getByRole("tab", { name: s.runs })).toHaveFocus();
  },
};

export const Vertical: Story = { tags: ["visual"], args: { orientation: "vertical" } };
