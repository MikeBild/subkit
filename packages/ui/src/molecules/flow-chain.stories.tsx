import type { Meta, StoryObj } from "@storybook/react-vite";
import { de } from "@ui/i18n/de";
import { deSamples as S } from "@ui/i18n/samples";
import { expect, userEvent, within } from "storybook/test";
import { FlowChain } from "./flow-chain";

const meta = {
  title: "Molecules/FlowChain",
  component: FlowChain,
  args: {
    size: "mini",
    steps: [
      { label: S.daily },
      { label: "Mail", detail: "Rechnungen" },
      { label: "Drive", detail: "Ablegen" },
    ],
  },
  argTypes: { size: { control: "inline-radio", options: ["mini", "large"] } },
} satisfies Meta<typeof FlowChain>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Mini: Story = {
  tags: ["visual"],
  play: async ({ canvasElement }) => {
    await expect(
      within(canvasElement).getByRole("img", {
        name: de.flow.chain(`${S.daily} → Mail: Rechnungen → Drive: Ablegen`),
      }),
    ).toBeVisible();
  },
};

export const Large: Story = { tags: ["visual"], args: { size: "large" } };

export const AgentChain: Story = {
  tags: ["visual"],
  args: {
    size: "large",
    steps: [
      { label: "Montags 07:00" },
      { label: "Agent", detail: "Preise finden", role: "agent" },
      { label: "Websuche", role: "read" },
      { label: "Eingang", role: "write" },
    ],
  },
};

export const LongChainStaysOnOneLine: Story = {
  args: {
    steps: [
      { label: "Bei jedem Release" },
      { label: "GitHub", detail: "Commits" },
      { label: "Filter", detail: "Nur Features" },
      { label: "KI", detail: "Entwurf" },
      { label: S.check },
      { label: "Umwandeln" },
      { label: "Notion", detail: "Seite" },
    ],
  },
  render: (args) => (
    <div className="w-48 border">
      <FlowChain {...args} />
    </div>
  ),
  play: async ({ canvasElement }) => {
    const chain = within(canvasElement).getByRole("img");
    await expect(chain.getBoundingClientRect().height).toBeLessThan(30);
  },
};

export const TooltipShowsFullText: Story = {
  play: async ({ canvasElement }) => {
    const nodes = canvasElement.querySelectorAll("[data-role]");
    const second = nodes.item(1);
    await userEvent.hover(second);
    const body = within(canvasElement.ownerDocument.body);
    await expect(await body.findByRole("tooltip")).toHaveTextContent("Mail: Rechnungen");
  },
};

export const LongChainWraps: Story = {
  tags: ["visual"],
  args: {
    size: "large",
    steps: [
      { label: "Bei jedem Release" },
      { label: "GitHub", detail: "Commits" },
      { label: "Filter", detail: "Nur Features" },
      { label: "KI", detail: "Entwurf" },
      { label: S.check },
      { label: "Umwandeln" },
      { label: "Notion", detail: "Seite" },
      { label: "Slack", detail: "Kanal #releases" },
      { label: "Eingang", detail: "Ergebnis" },
    ],
  },
  render: (args) => (
    <div className="w-48 border">
      <FlowChain {...args} />
    </div>
  ),
  play: async ({ canvasElement }) => {
    const chain = within(canvasElement).getByRole("img");
    await expect(chain.getBoundingClientRect().height).toBeGreaterThan(40);
    await expect(chain.scrollWidth).toBeLessThanOrEqual(chain.clientWidth);
    for (const node of canvasElement.querySelectorAll("[data-role]"))
      await expect(node.getBoundingClientRect().right).toBeLessThanOrEqual(
        chain.getBoundingClientRect().right + 0.5,
      );
  },
};
