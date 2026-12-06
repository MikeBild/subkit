import type { SettingAreaId } from "@/features/settings";
import { navigationVisible } from "./navigation";

export const HEADER_ACTIONS = ["activity", "notifications", "settings", "account"] as const;

export type AccountMenuEntry =
  | "profile"
  | "language"
  | "theme"
  | "apiAccess"
  | "pause"
  | "docs"
  | "releaseNotes"
  | "reportProblem"
  | "install"
  | "signOut";

export const ACCOUNT_MENU_HREF: Readonly<Partial<Record<AccountMenuEntry, string>>> = {
  profile: "/settings?area=profile",
  apiAccess: "/api-access",
  docs: "/docs",
};

export function accountMenu(input: {
  installOffered: boolean;
  permissions: readonly string[];
  settingAreas: readonly SettingAreaId[];
}): AccountMenuEntry[][] {
  const apiAccess =
    !input.settingAreas.includes("access") && navigationVisible(input.permissions, "/api-access");
  const reachable: AccountMenuEntry[] = [...(apiAccess ? (["apiAccess"] as const) : []), "pause"];
  return [
    ["profile"],
    ["language", "theme"],
    reachable,
    [
      "docs",
      "releaseNotes",
      "reportProblem",
      ...(input.installOffered ? (["install"] as const) : []),
    ],
    ["signOut"],
  ];
}
