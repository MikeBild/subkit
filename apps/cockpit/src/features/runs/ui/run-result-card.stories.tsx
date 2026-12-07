import type { Decorator, Meta, StoryObj } from "@storybook/react-vite";
import { expect, userEvent, waitFor, within } from "storybook/test";
import { type Locale, translate, translatePlural } from "@/lib/i18n";
import { I18nContext, type I18nValue } from "@/lib/i18n-context";
import { RunRecordsCard } from "./run-result-card";

const i18n = (locale: Locale): I18nValue => ({
  locale,
  preference: locale,
  setPreference: () => undefined,
  t: (key, values) => translate(locale, key, values),
  tn: (key, count, values) => translatePlural(locale, key, count, values),
  dateTime: (value) => String(value),
});

const withI18n: Decorator = (Story, context) => (
  <I18nContext.Provider value={i18n(context.globals.locale === "en" ? "en" : "de")}>
    <Story />
  </I18nContext.Provider>
);

const detail = {
  status: "succeeded",
  outcome: { steps: { succeeded: 3, total: 3 } },
  record_links: [
    {
      label: "acme/app#42",
      url: "https://github.com/acme/app/issues/42",
      connector: "github",
      connector_name: "GitHub",
      step_key: "create_issue",
    },
    {
      label: null,
      url: "https://www.notion.so/Plan-0123",
      connector: "notion",
      connector_name: "Notion",
      step_key: "write_page",
    },
  ],
};

const meta = {
  title: "Features/Runs/RunRecordsCard",
  component: RunRecordsCard,
  decorators: [withI18n],
  tags: ["visual"],
  args: { detail, title: "Succeeded", duration: "1.2 s", testId: "card" },
} satisfies Meta<typeof RunRecordsCard>;

export default meta;
type Story = StoryObj<typeof meta>;

export const WithRecords: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const links = canvas.getAllByRole("link");
    await expect(links[0]).toHaveAttribute("target", "_blank");
    await userEvent.click(canvas.getByTestId("card-details-toggle"));
    await waitFor(() => expect(canvas.getByTestId("card-records")).toBeVisible());
  },
};

export const WithoutRecords: Story = {
  args: { detail: { ...detail, record_links: [] } },
  play: async ({ canvasElement }) => {
    await expect(within(canvasElement).queryByTestId("card")).toBeNull();
  },
};
