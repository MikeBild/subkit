import { Panel, Pill } from "@ui/atoms/pill";
import type { ReactNode } from "react";
import { SectionHeading } from "@/components/cockpit/patterns";

export function ListGroup({
  id,
  title,
  children,
}: {
  id: string;
  title: string;
  children: ReactNode;
}) {
  return (
    <section className="grid gap-2" aria-labelledby={id} data-testid={id}>
      <SectionHeading id={id} className="text-sm font-semibold text-muted-foreground">
        {title}
      </SectionHeading>
      <Panel className="px-4 py-1">
        <ul className="divide-y">{children}</ul>
      </Panel>
    </section>
  );
}

export function ListRow({
  id,
  openId,
  name,
  summary,
  masked,
  environment,
  scope,
  onOpen,
}: {
  id: string;
  openId: string;
  name: string;
  summary: ReactNode;
  masked?: ReactNode;
  environment?: ReactNode;
  scope: string;
  onOpen(): void;
}) {
  return (
    <li data-testid={id}>
      <button
        type="button"
        onClick={onOpen}
        data-testid={openId}
        className="flex w-full flex-wrap items-center gap-3 rounded-md py-3 text-left outline-none focus-visible:ring-3 focus-visible:ring-ring/50"
      >
        <span className="min-w-0 flex-1">
          <span className="block font-mono text-sm font-medium [overflow-wrap:anywhere]">
            {name}
          </span>
          {masked}
          <span className="block text-xs text-muted-foreground">{summary}</span>
        </span>
        <span className="flex shrink-0 flex-wrap items-center gap-2">
          {environment}
          <Pill tone="neutral">{scope}</Pill>
        </span>
      </button>
    </li>
  );
}
