import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect } from "storybook/test";
import { storyText, withI18n } from "@/lib/story-i18n";
import { DecisionFailureNotice } from "./decision-failure-notice";

const meta = {
  component: DecisionFailureNotice,
  decorators: [withI18n],
  args: {
    failure: "sign_in",
    testId: "decision-error",
    location: { pathname: "/cockpit/chat/c1", search: "" },
  },
} satisfies Meta<typeof DecisionFailureNotice>;

export default meta;
type Story = StoryObj<typeof meta>;

export const SignInAgain: Story = {
  tags: ["visual"],
  play: async ({ canvas, globals }) => {
    await expect(
      canvas.getByText(storyText(globals, "chat.decision.signInTitle")),
    ).toBeInTheDocument();
    await expect(canvas.getByTestId("decision-error-sign-in")).toHaveAttribute(
      "href",
      expect.stringContaining("return_to=%2Fcockpit%2Fchat%2Fc1"),
    );
  },
};

export const TryAgain: Story = {
  args: { failure: "retry" },
  play: async ({ canvas, globals }) => {
    await expect(canvas.getByText(storyText(globals, "chat.decision.failed"))).toBeInTheDocument();
    await expect(canvas.queryByTestId("decision-error-sign-in")).toBeNull();
  },
};
