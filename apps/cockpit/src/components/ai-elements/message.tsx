import { cn } from "@ui/lib/utils";
import type { ComponentProps } from "react";
import { memo } from "react";
import { Streamdown } from "streamdown";

export type MessageResponseProps = ComponentProps<typeof Streamdown>;

const MARKDOWN_COMPONENTS = {
  a: ({ href, children, ...props }: ComponentProps<"a">) => (
    <a
      className="font-medium text-primary underline underline-offset-4"
      data-testid="message-link"
      href={href}
      {...props}
    >
      {children}
    </a>
  ),
};

export const MessageResponse = memo(
  ({ className, ...props }: MessageResponseProps) => (
    <Streamdown
      controls={false}
      components={MARKDOWN_COMPONENTS}
      className={cn(
        "w-full min-w-0 overflow-hidden text-pretty [&>*:first-child]:mt-0 [&>*:last-child]:mb-0",
        "[&_p]:break-words [&_p]:leading-6 [&_li]:break-words [&_li]:leading-6",
        "[&_[data-streamdown=table-container]]:max-w-full [&_[data-streamdown=table-container]]:overflow-x-auto",
        "[&_table]:min-w-full [&_table]:w-max [&_th]:whitespace-nowrap [&_td]:align-top",
        className,
      )}
      {...props}
    />
  ),
  (prevProps, nextProps) =>
    prevProps.children === nextProps.children && nextProps.isAnimating === prevProps.isAnimating,
);

MessageResponse.displayName = "MessageResponse";
