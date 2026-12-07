import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { WorkspaceSwitcher as SwitcherMenu } from "@ui/organisms/workspace-switcher";
import { Download, Settings } from "lucide-react";
import { useState } from "react";
import {
  getCurrentCockpitInstallation,
  revokeCockpitInstallation,
} from "@/api/cockpit-installations";
import { listMemberships, switchMembership } from "@/api/memberships";
import { broadcastTenantSwitch } from "@/api/tenant-context";
import { absolute, settingsHref } from "@/app/links";
import { useSession } from "@/app/session";
import { ConfirmDialog } from "@/components/cockpit/patterns";
import { InstallationDialog } from "@/features/pwa";
import { reportFailure } from "@/lib/action-failure";
import { useI18n } from "@/lib/i18n-context";
import { workspaceOptions } from "../model/workspace-options";

export function WorkspaceSwitcher() {
  const session = useSession();
  const { t } = useI18n();
  const client = useQueryClient();
  const [open, setOpen] = useState(false);
  const [installing, setInstalling] = useState(false);
  const [revoking, setRevoking] = useState(false);
  const query = useQuery({
    queryKey: ["identity-memberships"],
    queryFn: listMemberships,
    retry: false,
    enabled: session.identity_memberships,
  });
  const installation = useQuery({
    queryKey: ["cockpit-installation"],
    queryFn: getCurrentCockpitInstallation,
    retry: false,
  });
  const change = useMutation({
    mutationFn: switchMembership,
    onSuccess: async (_response, nextTenantId) => {
      broadcastTenantSwitch(nextTenantId);
      await client.cancelQueries();
      client.clear();
      window.location.replace(absolute("/"));
    },
    onError: () => setOpen(true),
  });
  const revoke = useMutation({
    mutationFn: (id: string) => revokeCockpitInstallation(id),
    onError: (failure) => reportFailure(t("common.actionFailed"), failure),
    onSuccess: async () => {
      await client.invalidateQueries({ queryKey: ["cockpit-installation"] });
      setRevoking(false);
    },
  });
  const currentInstallation = installation.data?.installation ?? null;
  return (
    <>
      <SwitcherMenu
        workspaces={workspaceOptions({
          items: query.data?.items,
          current: { id: session.tenant.id, name: session.tenant.display_name },
          words: {
            owner: t("workspace.owner"),
            admin: t("role.admin"),
            member: t("role.member"),
          },
        })}
        current={session.tenant.id}
        open={open}
        onOpenChange={setOpen}
        onSelect={(id) => {
          if (id !== session.tenant.id) change.mutate(id);
        }}
        pending={change.isPending ? change.variables : undefined}
        loading={session.identity_memberships && query.isPending}
        failed={Boolean(change.error || query.error)}
        note={query.data?.items.length === 1 ? t("workspace.single") : undefined}
        actions={[
          {
            id: "manage",
            label: t("workspace.manage"),
            icon: <Settings aria-hidden />,
            testId: "workspace-manage",
            onSelect: () =>
              window.location.assign(absolute(settingsHref(null, { area: "workspace" }))),
          },
          {
            id: "install",
            label: t("installation.install"),
            icon: <Download aria-hidden />,
            testId: "workspace-install",
            onSelect: () => {
              setOpen(false);
              setInstalling(true);
            },
          },
          ...(currentInstallation
            ? [
                {
                  id: "revoke",
                  label: t("installation.revoke"),
                  icon: <Download aria-hidden />,
                  tone: "destructive" as const,
                  testId: "workspace-revoke-installation",
                  onSelect: () => {
                    setOpen(false);
                    setRevoking(true);
                  },
                },
              ]
            : []),
        ]}
      />
      {currentInstallation ? (
        <ConfirmDialog
          open={revoking}
          onOpenChange={setRevoking}
          object={session.tenant.display_name}
          verb={t("installation.revoke")}
          consequence={t("installation.revokeConsequence")}
          destructive
          pending={revoke.isPending}
          onConfirm={() => revoke.mutate(currentInstallation.id)}
          testId="workspace-revoke-installation-dialog"
        />
      ) : null}
      <InstallationDialog
        open={installing}
        onOpenChange={setInstalling}
        tenantName={session.tenant.display_name}
        installation={currentInstallation}
      />
    </>
  );
}
