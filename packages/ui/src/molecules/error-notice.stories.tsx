import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, fn, userEvent, within } from "storybook/test";
import { moleculesASamples } from "../i18n/samples/molecules-a";
import { ErrorNotice, ErrorState, FieldError } from "./error-notice";

const s = moleculesASamples.de.errorNotice;
const at = Date.parse("2026-12-05T08:58:00Z");

const meta = {
  title: "Molecules/ErrorNotice",
  component: ErrorNotice,
  args: { kind: "upstreamTimeout", at, server: s.server, testId: "notice" },
  argTypes: { tone: { control: "inline-radio", options: ["danger", "warning"] } },
  decorators: [(Story) => <div className="max-w-lg">{Story()}</div>],
} satisfies Meta<typeof ErrorNotice>;

export default meta;
type Story = StoryObj<typeof meta>;

export const UnknownKind: Story = { tags: ["visual"] };

export const WithCopyAndActions: Story = {
  parameters: { a11y: { test: "todo" } },
  args: {
    title: s.title,
    body: s.body,
    meta: s.meta,
    primary: { label: s.retry, onClick: fn() },
    secondary: { label: s.details, onClick: fn() },
  },
  play: async ({ args, canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.click(canvas.getByRole("button", { name: s.retry }));
    await expect(args.primary?.onClick).toHaveBeenCalled();
    const toggle = canvas.getByTestId("notice-technical-toggle");
    await expect(toggle).toHaveAttribute("aria-expanded", "false");
    await userEvent.click(toggle);
    await expect(toggle).toHaveAttribute("aria-expanded", "true");
    await expect(canvas.getByTestId("notice-technical")).toHaveTextContent(s.server);
  },
};

export const RetryPending: Story = {
  args: { title: s.title, primary: { label: s.retry, onClick: fn(), pending: true } },
  play: async ({ canvasElement }) => {
    await expect(within(canvasElement).getByRole("button", { name: s.retry })).toBeDisabled();
  },
};

export const Warning: Story = {
  tags: ["visual"],
  args: { tone: "warning", title: s.title, body: s.body, technical: false },
};

export const InlineDetailsOpen: Story = {
  tags: ["visual"],
  parameters: { a11y: { test: "todo" } },
  args: {
    title: s.title,
    layout: "inline",
    rows: [
      ["HTTP", "504"],
      ["Run", "3f2b8c1e-7d4a-4f6b-9c2d-1a5e8b7c6d40"],
    ],
  },
  play: async ({ canvasElement }) => {
    await userEvent.click(within(canvasElement).getByTestId("notice-technical-toggle"));
  },
};

export const PageError: Story = {
  render: () => <ErrorState onRetry={fn()} onHome={fn()} at={at} testId="page-error" />,
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByRole("heading", { level: 1 })).toBeInTheDocument();
    await expect(canvas.getByTestId("page-error-retry")).toBeEnabled();
  },
};

export const InlineFieldError: Story = {
  tags: ["visual"],
  render: () => <FieldError>{moleculesASamples.de.field.urlError}</FieldError>,
};
