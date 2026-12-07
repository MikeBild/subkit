import type { Meta, StoryObj } from "@storybook/react-vite";
import { organismsSamples } from "@ui/i18n/samples/organisms";
import { uiDicts } from "@ui/lib/ui-context";
import { useState } from "react";
import { expect, fn, userEvent, waitFor, within } from "storybook/test";
import { FilterBar, type FilterSelect } from "./filter-bar";

const s = organismsSamples.de.filterBar;
const t = uiDicts.de;
const filtersButton = new RegExp(`^${t.common.filters}`);

type Args = {
  presentation: "panel" | "toolbar";
  count: 0 | 1 | 2 | 3;
  status: string;
  withReset: boolean;
  onApply?: (changes: Record<string, string>) => void;
  onSearch: (value: string) => void;
  onReset: () => void;
};

function Demo({
  presentation,
  count,
  status: initial,
  withReset,
  onApply,
  onSearch,
  onReset,
}: Args) {
  const [query, setQuery] = useState("");
  const [status, setStatus] = useState(initial);
  const [owner, setOwner] = useState("all");
  const [trigger, setTrigger] = useState("all");
  const selects: FilterSelect[] = [
    {
      label: s.statusLabel,
      value: status,
      onChange: setStatus,
      options: s.statusOptions,
      defaultValue: "all",
      testId: "status",
    },
    {
      label: s.ownerLabel,
      value: owner,
      onChange: setOwner,
      options: s.ownerOptions,
      defaultValue: "all",
      testId: "owner",
    },
    {
      label: s.triggerLabel,
      value: trigger,
      onChange: setTrigger,
      options: s.triggerOptions,
      defaultValue: "all",
      testId: "trigger",
    },
  ];
  return (
    <div className="max-w-3xl">
      <FilterBar
        presentation={presentation}
        search={{
          value: query,
          onChange: (value) => {
            setQuery(value);
            onSearch(value);
          },
          placeholder: s.search,
          testId: "filter-search",
        }}
        selects={selects.slice(0, count)}
        {...(withReset
          ? {
              reset: {
                label: s.reset,
                onClick: () => {
                  setStatus("all");
                  setOwner("all");
                  setTrigger("all");
                  onReset();
                },
              },
            }
          : {})}
        {...(onApply ? { onApply } : {})}
      />
      <output data-testid="filter-state" className="mt-4 block font-mono text-xs">
        {`${status}/${owner}/${trigger}`}
      </output>
    </div>
  );
}

const meta = {
  title: "Organisms/FilterBar",
  component: Demo,
  args: {
    presentation: "toolbar",
    count: 3,
    status: "all",
    withReset: true,
    onSearch: fn(),
    onReset: fn(),
  },
  argTypes: {
    presentation: { control: "inline-radio", options: ["toolbar", "panel"] },
    count: { control: "inline-radio", options: [0, 1, 2, 3] },
  },
} satisfies Meta<typeof Demo>;

export default meta;
type Story = StoryObj<typeof meta>;

export const SearchOnly: Story = { args: { count: 0, withReset: false }, tags: ["visual"] };

export const Toolbar: Story = { tags: ["visual"] };

export const ActiveFilters: Story = {
  args: { status: "failing" },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByTestId("filter-bar-active")).toHaveTextContent("1");
  },
};

export const Panel: Story = { args: { presentation: "panel" }, tags: ["visual"] };

export const SearchTyping: Story = {
  play: async ({ args, canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.type(canvas.getByRole("searchbox", { name: s.search }), "stripe");
    await waitFor(() => expect(args.onSearch).toHaveBeenLastCalledWith("stripe"));
  },
};

export const SheetAppliesDraft: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const body = within(canvasElement.ownerDocument.body);
    const open = canvas.getByRole("button", { name: filtersButton });
    await userEvent.click(open);
    const sheet = await body.findByRole("dialog", { name: t.common.filters });
    await userEvent.click(within(sheet).getByRole("combobox", { name: s.statusLabel }));
    await userEvent.click(
      await body.findByRole("option", { name: s.statusOptions[2]?.label ?? "" }),
    );
    await expect(canvas.getByTestId("filter-state")).toHaveTextContent("all/all/all");
    await userEvent.click(
      await within(sheet).findByRole("button", { name: t.common.applyFilters }),
    );
    await waitFor(() =>
      expect(canvas.getByTestId("filter-state")).toHaveTextContent("paused/all/all"),
    );
    await waitFor(() => expect(open).toHaveFocus());
  },
};

export const SheetEscapeRestoresFocus: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const body = within(canvasElement.ownerDocument.body);
    const open = canvas.getByRole("button", { name: filtersButton });
    await userEvent.click(open);
    await body.findByRole("dialog", { name: t.common.filters });
    await userEvent.keyboard("{Escape}");
    await waitFor(() => expect(body.queryByRole("dialog")).toBeNull());
    await waitFor(() => expect(open).toHaveFocus());
  },
};

export const ResetFromSheet: Story = {
  args: { status: "failing" },
  play: async ({ args, canvasElement }) => {
    const canvas = within(canvasElement);
    const body = within(canvasElement.ownerDocument.body);
    await userEvent.click(canvas.getByRole("button", { name: filtersButton }));
    await userEvent.click(await body.findByRole("button", { name: s.reset }));
    await expect(args.onReset).toHaveBeenCalledTimes(1);
    await waitFor(() =>
      expect(canvas.getByTestId("filter-state")).toHaveTextContent("all/all/all"),
    );
  },
};

export const ApplyCallback: Story = {
  args: { onApply: fn() },
  play: async ({ args, canvasElement }) => {
    const canvas = within(canvasElement);
    const body = within(canvasElement.ownerDocument.body);
    await userEvent.click(canvas.getByRole("button", { name: filtersButton }));
    const sheet = await body.findByRole("dialog", { name: t.common.filters });
    await userEvent.click(within(sheet).getByRole("combobox", { name: s.ownerLabel }));
    await userEvent.click(
      await body.findByRole("option", { name: s.ownerOptions[1]?.label ?? "" }),
    );
    await userEvent.click(
      await within(sheet).findByRole("button", { name: t.common.applyFilters }),
    );
    await expect(args.onApply).toHaveBeenCalledWith({ owner: "me" });
  },
};
