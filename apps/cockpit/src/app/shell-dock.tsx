import { useRouter } from "@tanstack/react-router";
import { ChatDock } from "@ui/molecules/chat-dock";
import { useEffect, useState } from "react";
import { useI18n } from "@/lib/i18n-context";
import { dockContextName, dockHref, dockReference, pageSubject } from "./chat-dock-model";
import { absolute } from "./links";
import { navigationItem } from "./navigation";

export function ShellDock({
  pathname,
  search,
  pageTitle,
}: {
  pathname: string;
  search: string;
  pageTitle: string | null;
}) {
  const { t } = useI18n();
  const router = useRouter();
  const subject = pageSubject(pathname);
  const nav = navigationItem(pathname, search);
  const name = dockContextName({ pageTitle, navLabel: nav ? t(nav.labelKey) : null });
  const [withContext, setWithContext] = useState(true);
  useEffect(() => {
    if (pathname) setWithContext(true);
  }, [pathname]);
  const context = withContext && dockReference(subject) && name ? name : undefined;
  return (
    <div data-testid="chat-dock">
      <ChatDock
        context={context}
        onClearContext={() => setWithContext(false)}
        placeholder={t("dock.placeholder")}
        shortPlaceholder={t("dock.placeholderShort")}
        subject={
          name ? { name, text: (shown) => t("dock.placeholderPage", { name: shown }) } : undefined
        }
        onSubmit={(text) =>
          router.history.push(absolute(dockHref({ text, subject, withContext: Boolean(context) })))
        }
      />
    </div>
  );
}
