import type { ComponentProps } from "react";
import { contextualHref } from "@/app/installation-context";
import { useI18n } from "@/lib/i18n-context";
import { SIGN_IN_LINK_PATH } from "../model/reauth";

function ChatMessageLink({ href, children, ...props }: ComponentProps<"a">) {
  const { t } = useI18n();
  let signIn = false;
  try {
    const url = new URL(href ?? "", window.location.origin);
    signIn =
      url.hostname === window.location.hostname &&
      SIGN_IN_LINK_PATH.test(url.pathname) &&
      Boolean(url.searchParams.get("grant"));
  } catch {}
  return (
    <a
      {...props}
      className="font-medium text-primary underline underline-offset-4 in-data-[side=answer]:text-accent-foreground in-data-[side=answer]:decoration-accent-foreground/70"
      data-testid="message-link"
      href={signIn ? "#chat-account-connection" : href ? contextualHref(href) : href}
      onClick={
        signIn
          ? (event) => {
              event.preventDefault();
              document
                .querySelectorAll('[data-testid="chat-reauth-card"]')
                .item(document.querySelectorAll('[data-testid="chat-reauth-card"]').length - 1)
                ?.scrollIntoView({ block: "center" });
            }
          : props.onClick
      }
    >
      {signIn ? t("chat.reauth.open") : children}
    </a>
  );
}
type HeadingProps = ComponentProps<"h1"> & { node?: unknown };

/** Headings in an answer follow the type roles: h1/h2 as a section, h3 and below as body text. */
function headingIn(level: "h1" | "h2" | "h3" | "h4" | "h5" | "h6", role: string) {
  const Heading = ({ node: _node, className: _className, ...props }: HeadingProps) => {
    const Tag = level;
    return <Tag {...props} className={role} data-chat-heading={level} />;
  };
  Heading.displayName = `ChatHeading${level.toUpperCase()}`;
  return Heading;
}

const SECTION_ROLE = "mt-4 mb-2 text-base font-semibold first:mt-0";
const BODY_ROLE = "mt-3 mb-1 text-sm font-semibold first:mt-0";

export const CHAT_MARKDOWN_COMPONENTS = {
  a: ChatMessageLink,
  h1: headingIn("h1", SECTION_ROLE),
  h2: headingIn("h2", SECTION_ROLE),
  h3: headingIn("h3", BODY_ROLE),
  h4: headingIn("h4", BODY_ROLE),
  h5: headingIn("h5", BODY_ROLE),
  h6: headingIn("h6", BODY_ROLE),
};
