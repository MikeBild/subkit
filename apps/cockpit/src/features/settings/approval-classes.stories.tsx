import {
  type ApprovalClassModes,
  FIXED_APPROVAL_CLASSES,
  PROFILE_MODES,
  profileModes,
  profileOf,
  SWITCHABLE_APPROVAL_CLASSES,
} from "@shared/approval-classes";
import type { Decorator, Meta, StoryObj } from "@storybook/react-vite";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { expect, userEvent, waitFor, within } from "storybook/test";
import { type StoryRequest, storyEngine } from "@/lib/story-engine";
import { storyText, withI18n } from "@/lib/story-i18n";
import { ApprovalClasses } from "./approval-classes";

const PATH = "/v1/workspace/approval-classes";

function workspace(initial: ApprovalClassModes) {
  let classes = { ...initial };
  const view = () => ({
    profile: profileOf(classes),
    classes,
    profiles: PROFILE_MODES,
    fixed: [...FIXED_APPROVAL_CLASSES],
    policy: "approvals.classes",
  });
  return storyEngine({
    [`GET ${PATH}`]: view,
    [`PUT ${PATH}`]: ({ body }: StoryRequest) => {
      const change = body as { profile?: keyof typeof PROFILE_MODES; classes?: ApprovalClassModes };
      classes = change.profile
        ? profileModes(change.profile, classes)
        : { ...classes, ...change.classes };
      return view();
    },
  });
}

let engine: ReturnType<typeof workspace> | null = null;

const withQuery: Decorator = (Story) => (
  <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
    <Story />
  </QueryClientProvider>
);

const meta = {
  title: "Features/Settings/ApprovalClasses",
  component: ApprovalClasses,
  decorators: [withI18n, withQuery],
  args: { tenant: "story" },
  beforeEach: () => {
    engine = workspace(PROFILE_MODES.standard);
    return () => engine?.restore();
  },
} satisfies Meta<typeof ApprovalClasses>;

export default meta;
type Story = StoryObj<typeof meta>;

const isOn = (element: HTMLElement) =>
  element.getAttribute("data-state") === "on" || element.getAttribute("aria-checked") === "true";

export const Standard: Story = {
  tags: ["visual"],
  play: async ({ canvas }) => {
    await expect(await canvas.findByTestId("approval-classes")).toBeVisible();
    await expect(isOn(canvas.getByTestId("approval-classes-profile-standard"))).toBe(true);
    await expect(isOn(canvas.getByTestId("approval-classes-mode-sign_in-allow"))).toBe(true);
    for (const kind of SWITCHABLE_APPROVAL_CLASSES.filter((k) => k !== "sign_in"))
      await expect(isOn(canvas.getByTestId(`approval-classes-mode-${kind}-ask`))).toBe(true);
    for (const kind of FIXED_APPROVAL_CLASSES)
      await expect(
        within(canvas.getByTestId(`approval-classes-fixed-${kind}`)).queryByRole("radio"),
      ).toBeNull();
  },
};

export const ChooseQuickProfile: Story = {
  play: async ({ canvas, globals }) => {
    await userEvent.click(await canvas.findByTestId("approval-classes-profile-quick"));
    await waitFor(() =>
      expect(isOn(canvas.getByTestId("approval-classes-profile-quick"))).toBe(true),
    );
    for (const kind of SWITCHABLE_APPROVAL_CLASSES)
      await expect(
        isOn(
          canvas.getByTestId(
            `approval-classes-mode-${kind}-${kind === "delete_revoke" ? "ask" : "allow"}`,
          ),
        ),
      ).toBe(true);
    await expect(canvas.getByTestId("approval-classes-profile-hint")).toHaveTextContent(
      storyText(globals, "workspace.approvalClasses.profileHint.quick"),
    );
    await expect(engine?.sent.filter((r) => r.method === "PUT").map((r) => r.body)).toEqual([
      { profile: "quick" },
    ]);
  },
};

export const ChangeOneRowBecomesCustom: Story = {
  play: async ({ canvas, globals }) => {
    await userEvent.click(await canvas.findByTestId("approval-classes-mode-runs-allow"));
    await waitFor(() =>
      expect(canvas.getByTestId("approval-classes-profile-hint")).toHaveTextContent(
        storyText(globals, "workspace.approvalClasses.profile.custom"),
      ),
    );
    for (const profile of ["careful", "standard", "quick"])
      await expect(isOn(canvas.getByTestId(`approval-classes-profile-${profile}`))).toBe(false);
    await expect(engine?.sent.filter((r) => r.method === "PUT").map((r) => r.body)).toEqual([
      { classes: { ...PROFILE_MODES.standard, runs: "allow" } },
    ]);
  },
};

export const AllowDeletingWarnsAndKeepsQuick: Story = {
  tags: ["visual"],
  play: async ({ canvas, globals }) => {
    await userEvent.click(await canvas.findByTestId("approval-classes-profile-quick"));
    await waitFor(() =>
      expect(isOn(canvas.getByTestId("approval-classes-profile-quick"))).toBe(true),
    );
    await expect(canvas.queryByTestId("approval-classes-delete-warning")).toBeNull();
    await userEvent.click(canvas.getByTestId("approval-classes-mode-delete_revoke-allow"));
    await waitFor(() =>
      expect(canvas.getByTestId("approval-classes-delete-warning")).toHaveTextContent(
        storyText(globals, "workspace.approvalClasses.deleteWarning"),
      ),
    );
    await expect(isOn(canvas.getByTestId("approval-classes-profile-quick"))).toBe(true);
  },
};

export const KeyboardOnly: Story = {
  play: async ({ canvas }) => {
    const ask = await canvas.findByTestId("approval-classes-mode-connector_changes-ask");
    ask.focus();
    await userEvent.keyboard("{ArrowRight}");
    const allow = canvas.getByTestId("approval-classes-mode-connector_changes-allow");
    await expect(allow).toHaveFocus();
    await userEvent.keyboard(" ");
    await waitFor(() => expect(isOn(allow)).toBe(true));
    await expect(engine?.sent.some((r) => r.method === "PUT")).toBe(true);
  },
};

export const LinkedRowsPointToPerConnectorRules: Story = {
  play: async ({ canvas }) => {
    for (const row of ["external", "egress"])
      await expect(
        await canvas.findByTestId(`approval-classes-linked-${row}-open`),
      ).toHaveAttribute("href", "#external-approvals");
  },
};
