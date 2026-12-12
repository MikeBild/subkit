import { AppMark } from "@ui/atoms/app-mark";
import { Avatar, AvatarFallback, initialsOf } from "@ui/atoms/avatar";
import { useUi } from "@ui/lib/ui-context";
import { cn } from "@ui/lib/utils";
import { UserRound } from "lucide-react";
import type { ReactNode } from "react";

function AuthorAvatar({ author }: { author?: string | undefined }) {
  const name = author?.trim();
  return (
    <Avatar aria-hidden data-slot="chat-bubble-author" className="mt-2 size-7 shrink-0 rounded-md">
      <AvatarFallback className="rounded-md bg-accent text-[11px] font-semibold tracking-wide text-accent-foreground">
        {name ? initialsOf(name) : <UserRound className="size-[18px]" strokeWidth={2.2} />}
      </AvatarFallback>
    </Avatar>
  );
}

const gutter = <span aria-hidden data-slot="chat-bubble-gutter" className="w-7 shrink-0" />;

export function ChatBubble({
  children,
  answer = false,
  continued = false,
  author,
  className,
}: {
  children: ReactNode;
  answer?: boolean;
  continued?: boolean;
  author?: string | undefined;
  className?: string | undefined;
}) {
  const { appName } = useUi();
  const bubble = cn(
    "min-w-0 max-w-[75%] rounded-xl px-4 py-3 text-sm leading-5",
    answer ? "bg-accent text-accent-foreground" : "bg-secondary text-foreground",
    className,
  );
  const row = cn("flex items-start gap-3", answer && "justify-end", continued ? "mt-1" : "mt-3");
  if (answer)
    return (
      <div className={row}>
        <div className={bubble}>{children}</div>
        {continued ? gutter : <AuthorAvatar author={author} />}
      </div>
    );
  return (
    <div className={row}>
      {continued ? gutter : <AppMark size="sm" className="mt-2" />}
      <div className={bubble}>
        {appName && <span className="sr-only">{appName}: </span>}
        {children}
      </div>
    </div>
  );
}
