import type { Meta, StoryObj } from "@storybook/react-vite";
import { Button } from "@ui/atoms/button";
import { organismsSamples } from "@ui/i18n/samples/organisms";
import { Bot, Settings, Workflow } from "lucide-react";
import { useState } from "react";
import { expect, fn, userEvent, waitFor, within } from "storybook/test";
import {
  Command,
  CommandDialog,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
  CommandSeparator,
  CommandShortcut,
} from "./command";

const s = organismsSamples.de.command;

type Args = {
  onSelect: (value: string) => void;
  workflows: readonly string[];
  separator?: boolean;
};

function Palette({ onSelect, workflows, separator }: Args) {
  return (
    <>
      <CommandInput placeholder={s.placeholder} aria-label={s.title} />
      <CommandList>
        <CommandEmpty>{s.empty}</CommandEmpty>
        {workflows.length > 0 ? (
          <CommandGroup heading={s.workflows}>
            {workflows.map((name, index) => (
              <CommandItem key={name} value={name} onSelect={() => onSelect(name)}>
                <Workflow aria-hidden />
                {name}
                {index === 0 ? <CommandShortcut>⌘1</CommandShortcut> : null}
              </CommandItem>
            ))}
          </CommandGroup>
        ) : null}
        {separator ? <CommandSeparator /> : null}
        <CommandGroup heading={s.agents}>
          {s.agentItems.map((name) => (
            <CommandItem key={name} value={name} onSelect={() => onSelect(name)}>
              <Bot aria-hidden />
              {name}
            </CommandItem>
          ))}
        </CommandGroup>
        <CommandGroup heading={s.settings}>
          {s.settingItems.map((name) => (
            <CommandItem key={name} value={name} onSelect={() => onSelect(name)}>
              <Settings aria-hidden />
              {name}
            </CommandItem>
          ))}
        </CommandGroup>
      </CommandList>
    </>
  );
}

function Inline(args: Args) {
  return (
    <Command label={s.title} className="max-w-md rounded-xl border">
      <Palette {...args} />
    </Command>
  );
}

const meta = {
  title: "Organisms/Command",
  component: Inline,
  args: { onSelect: fn(), workflows: s.workflowItems },
} satisfies Meta<typeof Inline>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = { tags: ["visual"] };

export const ManyItems: Story = {
  args: {
    workflows: [...s.workflowItems, ...s.workflowItems.map((name) => `${name} (2)`)],
  },
  tags: ["visual"],
};

export const NoWorkflows: Story = { args: { workflows: [] }, tags: ["visual"] };

export const TypingFiltersAndEnterSelects: Story = {
  play: async ({ args, canvasElement }) => {
    const canvas = within(canvasElement);
    const input = canvas.getByRole("combobox");
    await userEvent.type(input, s.query);
    await waitFor(() => expect(canvas.getAllByRole("option")).toHaveLength(1));
    await userEvent.keyboard("{Enter}");
    await expect(args.onSelect).toHaveBeenCalledWith(s.workflowItems[0]);
  },
};

export const WithSeparator: Story = {
  args: { separator: true },
  parameters: { a11y: { test: "todo" } },
  tags: ["visual"],
};

export const NothingFound: Story = {
  parameters: { a11y: { test: "todo" } },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.type(canvas.getByRole("combobox"), s.missing);
    await expect(await canvas.findByText(s.empty)).toBeVisible();
    await expect(canvas.queryAllByRole("option")).toHaveLength(0);
  },
};

export const ArrowKeysMove: Story = {
  play: async ({ args, canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.click(canvas.getByRole("combobox"));
    await userEvent.keyboard("{ArrowDown}{Enter}");
    await expect(args.onSelect).toHaveBeenCalledWith(s.workflowItems[1]);
  },
};

function DialogDemo(args: Args) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button variant="outline" onClick={() => setOpen(true)}>
        {s.trigger}
      </Button>
      <CommandDialog open={open} onOpenChange={setOpen} title={s.title} description={s.description}>
        <Command label={s.title}>
          <Palette
            {...args}
            onSelect={(value) => {
              args.onSelect(value);
              setOpen(false);
            }}
          />
        </Command>
      </CommandDialog>
    </>
  );
}

export const InDialog: Story = {
  render: (args) => <DialogDemo {...args} />,
  play: async ({ args, canvasElement }) => {
    const canvas = within(canvasElement);
    const body = within(canvasElement.ownerDocument.body);
    const trigger = canvas.getByRole("button", { name: s.trigger });
    await userEvent.click(trigger);
    const dialog = await body.findByRole("dialog", { name: s.title });
    await userEvent.type(within(dialog).getByRole("combobox"), s.query);
    await userEvent.keyboard("{Enter}");
    await expect(args.onSelect).toHaveBeenCalledWith(s.workflowItems[0]);
    await waitFor(() => expect(body.queryByRole("dialog")).toBeNull());
  },
};

export const DialogEscapeRestoresFocus: Story = {
  render: (args) => <DialogDemo {...args} />,
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const body = within(canvasElement.ownerDocument.body);
    const trigger = canvas.getByRole("button", { name: s.trigger });
    await userEvent.click(trigger);
    await body.findByRole("dialog", { name: s.title });
    await userEvent.keyboard("{Escape}");
    await waitFor(() => expect(body.queryByRole("dialog")).toBeNull());
    await waitFor(() => expect(trigger).toHaveFocus());
  },
};
