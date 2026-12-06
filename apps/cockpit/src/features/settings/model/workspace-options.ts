import type { WorkspaceOption } from "@ui/organisms/workspace-switcher";
import type { Membership } from "@/api/memberships";

export function workspaceOptions(input: {
  items: readonly Membership[] | undefined;
  current: { id: string; name: string };
  words: { owner: string; admin: string; member: string };
}): WorkspaceOption[] {
  const role = (item: Membership) =>
    item.is_owner
      ? input.words.owner
      : item.role === "admin"
        ? input.words.admin
        : item.role === "member"
          ? input.words.member
          : item.role;
  const listed = (input.items ?? []).map((item) => ({
    id: item.tenant_id,
    name: item.display_name,
    meta: role(item),
    own: item.is_owner,
  }));
  return listed.some((item) => item.id === input.current.id)
    ? listed
    : [{ id: input.current.id, name: input.current.name }, ...listed];
}
