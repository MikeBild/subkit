import { buttonVariants } from "@ui/atoms/button";
import { IconTile } from "@ui/atoms/icon-tile";
import { cn } from "@ui/lib/utils";
import { Download, File, type LucideIcon } from "lucide-react";

export function FileTile({
  name,
  meta,
  href,
  downloadLabel,
  icon = File,
  className,
}: {
  name: string;
  meta?: string | undefined;
  href?: string | undefined;
  downloadLabel: string;
  icon?: LucideIcon;
  className?: string | undefined;
}) {
  return (
    <div
      data-slot="file-tile"
      className={cn("flex min-w-0 items-center gap-3 rounded-md border bg-card p-3", className)}
    >
      <IconTile icon={icon} size="sm" />
      <div className="flex min-w-0 flex-1 flex-col">
        <span className="truncate text-sm font-medium" title={name}>
          {name}
        </span>
        {meta ? <span className="truncate text-xs text-muted-foreground">{meta}</span> : null}
      </div>
      {href ? (
        <a
          href={href}
          download={name}
          rel="noopener noreferrer"
          className={buttonVariants({ variant: "outline", size: "sm" })}
        >
          <Download aria-hidden />
          {downloadLabel}
          <span className="sr-only">: {name}</span>
        </a>
      ) : null}
    </div>
  );
}
