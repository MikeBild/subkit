import { Button } from "@ui/atoms/button";
import { PREFETCH_MARGIN, scrollRoot, wantsNextPage } from "@ui/lib/infinite-scroll";
import type { InfiniteRows } from "@ui/lib/table";
import { useI18n } from "@ui/lib/ui-context";
import { cn } from "@ui/lib/utils";
import { Loader2 } from "lucide-react";
import { useEffect, useRef } from "react";

export function InfiniteSentinel({
  infinite,
  testId,
  className,
}: {
  infinite: InfiniteRows;
  testId: string;
  className?: string | undefined;
}) {
  const { t } = useI18n();
  const sentinel = useRef<HTMLDivElement>(null);
  const { fetchNextPage, hasNextPage, isFetchingNextPage } = infinite;
  useEffect(() => {
    const element = sentinel.current;
    if (!element || !hasNextPage || isFetchingNextPage) return;
    if (typeof IntersectionObserver === "undefined") return;
    const root = scrollRoot(element, (box) => getComputedStyle(box).overflowY);
    const observer = new IntersectionObserver(
      (entries) => {
        if (wantsNextPage(entries, { hasNextPage, isFetchingNextPage })) void fetchNextPage();
      },
      { root, rootMargin: PREFETCH_MARGIN },
    );
    observer.observe(element);
    return () => observer.disconnect();
  }, [fetchNextPage, hasNextPage, isFetchingNextPage]);
  if (!hasNextPage && !isFetchingNextPage) return null;
  return (
    <div
      ref={sentinel}
      className={cn(
        "flex h-11 items-center justify-center text-sm text-muted-foreground",
        className,
      )}
      data-slot="infinite-sentinel"
      data-testid={testId}
    >
      {isFetchingNextPage ? (
        <span role="status" className="inline-flex items-center gap-2">
          <Loader2 aria-hidden="true" className="size-4 animate-spin motion-reduce:animate-none" />
          {t.table.loadingMore}
        </span>
      ) : (
        <Button
          variant="ghost"
          size="sm"
          onClick={() => void fetchNextPage()}
          data-testid={`${testId}-load-more`}
        >
          {t.collection.loadMore}
        </Button>
      )}
    </div>
  );
}
