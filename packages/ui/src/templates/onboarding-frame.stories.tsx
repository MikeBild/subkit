import type { Meta, StoryObj } from "@storybook/react-vite";
import { Button } from "@ui/atoms/button";
import { StepDots } from "@ui/atoms/step-dots";
import { organismsSamples } from "@ui/i18n/samples/organisms";
import { StepFooter } from "@ui/molecules/step-footer";
import { useState } from "react";
import { expect, fn, userEvent, within } from "storybook/test";
import { OnboardingFrame } from "./onboarding-frame";

const s = organismsSamples.de.onboarding;

type Args = {
  start: number;
  withFoot: boolean;
  withActions: boolean;
  onFinish: () => void;
  onSignOut: () => void;
};

function Flow({ start, withFoot, withActions, onFinish, onSignOut }: Args) {
  const [step, setStep] = useState(start);
  const total = s.steps.length;
  const current = s.steps[step] ?? s.steps[0];
  const last = step === total - 1;
  return (
    <div className="h-[560px] border">
      <OnboardingFrame
        brand={s.brand}
        actions={
          withActions ? (
            <Button variant="ghost" size="sm" onClick={onSignOut}>
              {s.signOut}
            </Button>
          ) : undefined
        }
        dots={<StepDots current={step} total={total} label={`${step + 1}/${total}`} />}
        foot={withFoot ? s.foot : undefined}
      >
        <h1 className="font-heading text-2xl font-semibold">{current?.title}</h1>
        <p className="mt-2 text-muted-foreground">{current?.body}</p>
        <StepFooter
          backLabel={s.back}
          nextLabel={s.next}
          label={last ? s.finish : undefined}
          back={step > 0 ? () => setStep(step - 1) : undefined}
          next={last ? onFinish : () => setStep(step + 1)}
          skip={last ? undefined : () => setStep(total - 1)}
          skipLabel={s.skip}
          testId="onboarding"
        />
      </OnboardingFrame>
    </div>
  );
}

const meta = {
  title: "Templates/OnboardingFrame",
  component: Flow,
  args: { start: 0, withFoot: true, withActions: true, onFinish: fn(), onSignOut: fn() },
} satisfies Meta<typeof Flow>;

export default meta;
type Story = StoryObj<typeof meta>;

export const FirstStep: Story = { tags: ["visual"] };

export const MiddleStep: Story = { args: { start: 1 }, tags: ["visual"] };

export const LastStep: Story = { args: { start: 3 }, tags: ["visual"] };

export const Bare: Story = { args: { withFoot: false, withActions: false }, tags: ["visual"] };

export const NextAndBack: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByRole("heading", { name: s.steps[0]?.title ?? "" })).toBeVisible();
    await userEvent.click(canvas.getByRole("button", { name: s.next }));
    await expect(canvas.getByRole("heading", { name: s.steps[1]?.title ?? "" })).toBeVisible();
    await userEvent.click(canvas.getByRole("button", { name: s.back }));
    await expect(canvas.getByRole("heading", { name: s.steps[0]?.title ?? "" })).toBeVisible();
  },
};

export const SkipThenFinish: Story = {
  play: async ({ args, canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.click(canvas.getByRole("button", { name: s.skip }));
    await expect(canvas.getByRole("heading", { name: s.steps[3]?.title ?? "" })).toBeVisible();
    await userEvent.click(canvas.getByRole("button", { name: s.finish }));
    await expect(args.onFinish).toHaveBeenCalledTimes(1);
  },
};
