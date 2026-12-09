import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, fn, userEvent, within } from "storybook/test";
import { withI18n } from "@/lib/story-i18n";
import { type ModelCheckFailure, modelCheckFailureOf } from "../model/model-check";
import { ModelCheckNotice } from "./model-check-notice";

function failure(input: Parameters<typeof modelCheckFailureOf>[0]): ModelCheckFailure {
  const parsed = modelCheckFailureOf(input);
  if (!parsed) throw new Error("unknown check code");
  return parsed;
}

const meta = {
  title: "Features/Settings/ModelCheckNotice",
  component: ModelCheckNotice,
  decorators: [withI18n],
  args: {
    failure: failure({
      code: "ai_connection_model_not_found",
      reason: "The model `gpt-5-turbo` does not exist or you do not have access to it.",
      suggested_model: "gpt-4.1-nano",
    }),
    onSwitch: fn(),
    onContinue: fn(),
    testId: "model-check",
  },
} satisfies Meta<typeof ModelCheckNotice>;

export default meta;
type Story = StoryObj<typeof meta>;

export const ModelNotFoundWithSuggestion: Story = {
  play: async ({ canvasElement, args }) => {
    const canvas = within(canvasElement);
    await userEvent.click(canvas.getByTestId("model-check-switch"));
    await expect(args.onSwitch).toHaveBeenCalledWith("gpt-4.1-nano");
  },
};

export const ModelNotFoundWithSuggestionEnglish: Story = { globals: { locale: "en" } };

export const QuotaExhausted: Story = {
  args: {
    failure: failure({
      code: "ai_connection_quota_exhausted",
      reason:
        "You exceeded your current quota, please check your plan and billing details. For more information on this error, read the docs: https://platform.openai.com.",
    }),
  },
};

export const QuotaExhaustedEnglish: Story = {
  args: QuotaExhausted.args,
  globals: { locale: "en" },
};

export const KeyRejected: Story = {
  args: {
    failure: failure({
      code: "ai_connection_key_rejected",
      reason:
        "Incorrect API key provided: sk-proj-***. You can find your API key at https://platform.openai.com.",
    }),
  },
};

export const Timeout: Story = {
  args: {
    failure: failure({ code: "ai_connection_timeout", reason: "No answer within 20 s." }),
  },
};

export const RefusedEnglish: Story = {
  args: {
    failure: failure({
      code: "ai_connection_model_refused",
      reason: "Cannot connect to API: connect ECONNREFUSED 127.0.0.1:11434",
    }),
  },
  globals: { locale: "en" },
};

export const FreeVariantWithTerms: Story = {
  args: {
    failure: failure({
      code: "ai_connection_quota_exhausted",
      reason: "Insufficient credits. Add more using https://openrouter.ai",
      suggested_model: "meta-llama/llama-3.3-70b:free",
      suggested_model_terms_url: "https://openrouter.ai/terms",
    }),
  },
};
