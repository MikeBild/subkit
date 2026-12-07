import { expect, test } from "bun:test";
import { render } from "@/components/cockpit/patterns/test-utils";
import { translate } from "@/lib/i18n";
import { WelcomeFormSkeleton } from "./welcome";

test("the welcome skeleton keeps the group heading and its three fields", () => {
  const html = render(<WelcomeFormSkeleton />, "en");
  expect(html).toContain(translate("en", "welcome.group.you"));
  expect(html).toContain("flex flex-col gap-8");
  expect(html.split('data-slot="field-skeleton"').length - 1).toBe(3);
  expect(html).toContain("h-10 w-full rounded-control");
});
