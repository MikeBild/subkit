import type { Meta, StoryObj } from "@storybook/react-vite";
import { SignInServiceConfirm } from "./sign-in-service-confirm";

const meta = {
  title: "Cockpit/Connectors/SignInServiceConfirm",
  component: SignInServiceConfirm,
  args: { issuer: "https://login.example.com/oauth2/default" },
} satisfies Meta<typeof SignInServiceConfirm>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {};
