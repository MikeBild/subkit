import type { Meta, StoryObj } from "@storybook/react-vite";
import { moleculesASamples } from "../i18n/samples/molecules-a";
import { EnvChip } from "./env-chip";

const s = moleculesASamples.de.env;

const meta = {
  title: "Molecules/EnvChip",
  component: EnvChip,
  tags: ["visual"],
  args: { env: "test", label: s.test },
  argTypes: { env: { control: "inline-radio", options: ["test", "prod"] } },
} satisfies Meta<typeof EnvChip>;

export default meta;
type Story = StoryObj<typeof meta>;

export const TestEnv: Story = {};

export const Production: Story = { args: { env: "prod", label: s.prod } };

export const Both: Story = {
  render: () => (
    <div className="flex gap-2">
      <EnvChip env="test" label={s.test} />
      <EnvChip env="prod" label={s.prod} />
    </div>
  ),
};
