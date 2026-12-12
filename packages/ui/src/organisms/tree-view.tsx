import { useI18n } from "@ui/lib/ui-context";
import { cn } from "@ui/lib/utils";
import { ChevronRight } from "lucide-react";
import { type ReactNode, useState } from "react";

export interface TreeNode {
  readonly id: string;
  readonly label: string;
  readonly value?: ReactNode;
  readonly hint?: string | undefined;
  readonly children?: readonly TreeNode[] | undefined;
}

const PAGE = 50;

function Branch({
  nodes,
  depth,
  openDepth,
}: {
  nodes: readonly TreeNode[];
  depth: number;
  openDepth: number;
}) {
  const { t } = useI18n();
  const [limit, setLimit] = useState(PAGE);
  const shown = nodes.slice(0, limit);
  return (
    <ul className={cn("flex min-w-0 flex-col", depth > 0 && "ml-3 border-l pl-2")}>
      {shown.map((node) => (
        <Item key={node.id} node={node} depth={depth} openDepth={openDepth} />
      ))}
      {nodes.length > limit ? (
        <li>
          <button
            type="button"
            className="rounded-sm px-1 py-0.5 text-xs font-medium text-accent hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            onClick={() => setLimit(nodes.length)}
          >
            {t.catalog.result.more(nodes.length - limit)}
          </button>
        </li>
      ) : null}
    </ul>
  );
}

function Item({ node, depth, openDepth }: { node: TreeNode; depth: number; openDepth: number }) {
  const [open, setOpen] = useState(depth < openDepth);
  const branch = node.children !== undefined;
  return (
    <li className="min-w-0" data-slot="tree-node">
      <div className="flex min-w-0 items-baseline gap-1.5 py-0.5 text-sm">
        {branch ? (
          <button
            type="button"
            aria-expanded={open}
            onClick={() => setOpen(!open)}
            className="-ml-1 inline-flex min-w-0 shrink-0 items-center gap-1 rounded-sm px-1 font-mono text-xs font-semibold hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <ChevronRight
              aria-hidden
              className={cn("size-3.5 shrink-0 transition-transform", open && "rotate-90")}
            />
            <span className="truncate">{node.label}</span>
          </button>
        ) : (
          <span className="shrink-0 font-mono text-xs font-semibold text-muted-foreground">
            {node.label}
          </span>
        )}
        {node.value !== undefined ? (
          <span className="min-w-0 break-words [overflow-wrap:anywhere]">{node.value}</span>
        ) : null}
        {node.hint ? (
          <span className="shrink-0 text-xs text-muted-foreground">{node.hint}</span>
        ) : null}
      </div>
      {branch && open && node.children ? (
        <Branch nodes={node.children} depth={depth + 1} openDepth={openDepth} />
      ) : null}
    </li>
  );
}

export function TreeView({
  nodes,
  label,
  openDepth = 1,
  className,
}: {
  nodes: readonly TreeNode[];
  label: string;
  openDepth?: number;
  className?: string | undefined;
}) {
  return (
    <section aria-label={label} data-slot="tree-view" className={cn("min-w-0", className)}>
      <Branch nodes={nodes} depth={0} openDepth={openDepth} />
    </section>
  );
}
