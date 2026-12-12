import type { Meta, StoryObj } from "@storybook/react-vite";
import { Button } from "@ui/atoms/button";
import { ChevronDown, Copy, FolderOpen, Pause, Play, Trash2 } from "lucide-react";
import { useState } from "react";
import { expect, fn, userEvent, waitFor, within } from "storybook/test";
import { moleculesASamples } from "../i18n/samples/molecules-a";
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuShortcut,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  DropdownMenuTrigger,
} from "./dropdown-menu";

const s = moleculesASamples.de.menu;
const onRun = fn();

const meta = {
  title: "Molecules/DropdownMenu",
  component: DropdownMenu,
  args: { modal: false },
  render: (args) => (
    <DropdownMenu {...args}>
      <DropdownMenuTrigger asChild>
        <Button variant="outline">
          {s.trigger}
          <ChevronDown aria-hidden />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent className="w-56">
        <DropdownMenuLabel>{s.label}</DropdownMenuLabel>
        <DropdownMenuGroup>
          <DropdownMenuItem>
            <FolderOpen aria-hidden />
            {s.open}
          </DropdownMenuItem>
          <DropdownMenuItem onSelect={onRun}>
            <Play aria-hidden />
            {s.run}
            <DropdownMenuShortcut>⌘R</DropdownMenuShortcut>
          </DropdownMenuItem>
          <DropdownMenuItem>
            <Copy aria-hidden />
            {s.duplicate}
          </DropdownMenuItem>
          <DropdownMenuItem disabled>
            <Pause aria-hidden />
            {s.pause}
          </DropdownMenuItem>
        </DropdownMenuGroup>
        <DropdownMenuSeparator />
        <DropdownMenuSub>
          <DropdownMenuSubTrigger>{s.more}</DropdownMenuSubTrigger>
          <DropdownMenuSubContent>
            <DropdownMenuItem>{s.exportJson}</DropdownMenuItem>
            <DropdownMenuItem>{s.exportYaml}</DropdownMenuItem>
          </DropdownMenuSubContent>
        </DropdownMenuSub>
        <DropdownMenuSeparator />
        <DropdownMenuItem variant="destructive">
          <Trash2 aria-hidden />
          {s.remove}
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  ),
} satisfies Meta<typeof DropdownMenu>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Closed: Story = {};

export const Open: Story = { tags: ["visual"], args: { defaultOpen: true } };

export const KeyboardNavigation: Story = {
  play: async ({ canvasElement }) => {
    const trigger = within(canvasElement).getByRole("button", { name: s.trigger });
    const body = within(canvasElement.ownerDocument.body);
    trigger.focus();
    await userEvent.keyboard("{Enter}");
    const menu = await body.findByRole("menu");
    await waitFor(() => expect(within(menu).getByRole("menuitem", { name: s.open })).toHaveFocus());
    await userEvent.keyboard("{ArrowDown}");
    await expect(within(menu).getByRole("menuitem", { name: /⌘R/ })).toHaveFocus();
    await userEvent.keyboard("{Escape}");
    await waitFor(() => expect(body.queryByRole("menu")).not.toBeInTheDocument());
    await expect(trigger).toHaveFocus();
  },
};

export const SelectRunsAction: Story = {
  play: async ({ canvasElement }) => {
    const body = within(canvasElement.ownerDocument.body);
    await userEvent.click(within(canvasElement).getByRole("button", { name: s.trigger }));
    await userEvent.click(await body.findByRole("menuitem", { name: /⌘R/ }));
    await expect(onRun).toHaveBeenCalled();
    await waitFor(() => expect(body.queryByRole("menu")).not.toBeInTheDocument());
  },
};

export const CheckboxAndRadio: Story = {
  render: (args) => {
    const [compact, setCompact] = useState(true);
    const [sort, setSort] = useState("date");
    return (
      <DropdownMenu {...args}>
        <DropdownMenuTrigger asChild>
          <Button variant="outline">{s.view}</Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent className="w-56">
          <DropdownMenuCheckboxItem checked={compact} onCheckedChange={setCompact}>
            {s.compact}
          </DropdownMenuCheckboxItem>
          <DropdownMenuCheckboxItem checked={false}>{s.showRuns}</DropdownMenuCheckboxItem>
          <DropdownMenuSeparator />
          <DropdownMenuLabel inset>{s.sort}</DropdownMenuLabel>
          <DropdownMenuRadioGroup value={sort} onValueChange={setSort}>
            <DropdownMenuRadioItem value="name">{s.byName}</DropdownMenuRadioItem>
            <DropdownMenuRadioItem value="date">{s.byDate}</DropdownMenuRadioItem>
          </DropdownMenuRadioGroup>
        </DropdownMenuContent>
      </DropdownMenu>
    );
  },
  play: async ({ canvasElement }) => {
    const body = within(canvasElement.ownerDocument.body);
    const trigger = within(canvasElement).getByRole("button", { name: s.view });
    await userEvent.click(trigger);
    const compact = await body.findByRole("menuitemcheckbox", { name: s.compact });
    await expect(compact).toHaveAttribute("aria-checked", "true");
    await userEvent.click(compact);
    await userEvent.click(trigger);
    await expect(await body.findByRole("menuitemcheckbox", { name: s.compact })).toHaveAttribute(
      "aria-checked",
      "false",
    );
    await expect(body.getByRole("menuitemradio", { name: s.byDate })).toHaveAttribute(
      "aria-checked",
      "true",
    );
  },
};
