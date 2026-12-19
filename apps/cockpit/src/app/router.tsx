import {
  createRootRoute,
  createRoute,
  createRouter,
  Navigate,
  Outlet,
  useRouterState,
} from "@tanstack/react-router";
import { NotFoundPage, RouteErrorPage } from "@/components/failure-state";
import { ConnectorsPage } from "@/features/connectors";
import {
  FilePage,
  FilesPage,
  InboxEntryPage,
  SkillCandidatesPage,
  SkillPage,
  SkillsPage,
  SourcePage,
  SourcesPage,
} from "@/features/knowledge";
import { NotesPage } from "@/features/notes";
import { SettingsShell, TelegramChannel } from "@/features/settings";
import { UsagePage } from "@/features/usage";
import { AgentRoute } from "@/pages/agent-detail";
import { AgentsPage } from "@/pages/agents";
import { ApiAccessPage } from "@/pages/api-access";
import { AuditPage } from "@/pages/audit";
import { CatalogDetailPage, type DetailResource } from "@/pages/catalog-detail";
import { ChatPage } from "@/pages/chat";
import { DocsArticlePage, DocsIndexPage } from "@/pages/docs";
import { FinalRunLinkPage } from "@/pages/final-run-link";
import { InboxPage } from "@/pages/inbox";
import { RunPage } from "@/pages/run-page";
import { SettingsPage } from "@/pages/settings";
import { TaskRunLinkPage } from "@/pages/task-run-link";
import { VaultPage } from "@/pages/vault";
import { WorkflowsPage } from "@/pages/workflows";
import { cockpitBasePath } from "./installation-context";
import { absolute, attentionHref, reviewFromUrl } from "./links";
import { homePath } from "./navigation";
import {
  CHAT_ROUTES,
  movedTarget,
  PAGE_ROUTES,
  type PageRoute,
  REDIRECT_ROUTES,
} from "./route-table";
import { useSession } from "./session";
import { AppShell } from "./shell";

function CockpitRoot() {
  const channelAssistant = useRouterState({
    select: (state) => state.matches.some((match) => match.routeId === "/settings/telegram"),
  });
  return channelAssistant ? <Outlet /> : <AppShell />;
}
const rootRoute = createRootRoute({ component: CockpitRoot, notFoundComponent: NotFoundPage });

const [CHAT_PATH, NEW_CHAT_PATH, CONVERSATION_PATH] = CHAT_ROUTES;

const chatRoutes = [
  createRoute({ getParentRoute: () => rootRoute, path: CHAT_PATH, component: ChatPage }),
  createRoute({ getParentRoute: () => rootRoute, path: NEW_CHAT_PATH, component: ChatPage }),
  createRoute({ getParentRoute: () => rootRoute, path: CONVERSATION_PATH, component: ChatPage }),
];

function HomeRedirect() {
  const session = useSession();
  const to = reviewFromUrl(window.location.search)
    ? attentionHref()
    : homePath(session.permissions);
  return <Navigate to={to} search={true} hash={true} replace />;
}

const PAGE_COMPONENTS: Record<PageRoute, () => React.ReactElement> = {
  "/": HomeRedirect,
  "/audit": AuditPage,
  "/usage": () => (
    <SettingsShell active="usage">
      <UsagePage />
    </SettingsShell>
  ),
  "/api-access": () => (
    <SettingsShell active="api">
      <ApiAccessPage />
    </SettingsShell>
  ),
  "/settings": SettingsPage,
  "/settings/telegram": TelegramChannel,
  "/vault": VaultPage,
};

const dedicatedRoutes = PAGE_ROUTES.map((path) =>
  createRoute({ getParentRoute: () => rootRoute, path, component: PAGE_COMPONENTS[path] }),
);

const redirectRoutes = REDIRECT_ROUTES.map((path) =>
  createRoute({
    getParentRoute: () => rootRoute,
    path,
    beforeLoad: () => {
      window.location.replace(absolute(movedTarget(window.location.search, path)));
    },
  }),
);

const knowledgeRoutes = [
  createRoute({
    getParentRoute: () => rootRoute,
    path: "/intake",
    component: () => <InboxPage permissions={useSession().permissions} />,
  }),
  createRoute({
    getParentRoute: () => rootRoute,
    path: "/intake/$resourceId",
    component: InboxEntryPage,
  }),
  createRoute({
    getParentRoute: () => rootRoute,
    path: "/knowledge",
    component: () => (
      <SettingsShell active="library">
        <SourcesPage />
      </SettingsShell>
    ),
  }),
  createRoute({
    getParentRoute: () => rootRoute,
    path: "/knowledge/$resourceId",
    component: SourcePage,
  }),
  createRoute({
    getParentRoute: () => rootRoute,
    path: "/skills",
    component: () => (
      <SettingsShell active="skills">
        <SkillsPage />
      </SettingsShell>
    ),
  }),
  createRoute({
    getParentRoute: () => rootRoute,
    path: "/skills/candidates",
    component: () => (
      <SettingsShell active="skills">
        <SkillCandidatesPage />
      </SettingsShell>
    ),
  }),
  createRoute({
    getParentRoute: () => rootRoute,
    path: "/skills/$resourceId",
    component: SkillPage,
  }),
];

const taskRoutes = [
  createRoute({
    getParentRoute: () => rootRoute,
    path: "/tasks",
    component: () => <AgentsPage permissions={useSession().permissions} />,
  }),
  createRoute({
    getParentRoute: () => rootRoute,
    path: "/tasks/$resourceId",
    component: () => <AgentRoute permissions={useSession().permissions} />,
  }),
];

function SettingsNotesPage() {
  return (
    <SettingsShell active="notes">
      <NotesPage />
    </SettingsShell>
  );
}

const notesRoutes = [
  createRoute({
    getParentRoute: () => rootRoute,
    path: "/notes",
    component: SettingsNotesPage,
  }),
  createRoute({
    getParentRoute: () => rootRoute,
    path: "/notes/$resourceId",
    component: SettingsNotesPage,
  }),
];

function SettingsFilesPage() {
  return (
    <SettingsShell active="files">
      <FilesPage />
    </SettingsShell>
  );
}

const filesRoutes = [
  createRoute({
    getParentRoute: () => rootRoute,
    path: "/files",
    component: SettingsFilesPage,
  }),
  createRoute({
    getParentRoute: () => rootRoute,
    path: "/incoming/files",
    component: SettingsFilesPage,
  }),
  createRoute({
    getParentRoute: () => rootRoute,
    path: "/files/$resourceId",
    component: FilePage,
  }),
];

const runRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/runs/$runId",
  component: RunPage,
});

const taskRunRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/task-runs/$runId",
  component: TaskRunLinkPage,
});

const finalRunRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/final-run",
  component: FinalRunLinkPage,
});

const docsRoutes = [
  createRoute({ getParentRoute: () => rootRoute, path: "/docs", component: DocsIndexPage }),
  createRoute({ getParentRoute: () => rootRoute, path: "/docs/$slug", component: DocsArticlePage }),
];

const CATALOG_PAGES = ["workflows", "connectors"] as const satisfies readonly DetailResource[];

const catalogRoutes = CATALOG_PAGES.flatMap((resource) => [
  createRoute({
    getParentRoute: () => rootRoute,
    path: `/${resource}`,
    component: () => {
      const session = useSession();
      if (resource === "connectors")
        return (
          <SettingsShell active="connectors">
            <ConnectorsPage />
          </SettingsShell>
        );
      return <WorkflowsPage permissions={session.permissions} />;
    },
  }),
  createRoute({
    getParentRoute: () => rootRoute,
    path: `/${resource}/$resourceId`,
    component: () => {
      const session = useSession();
      return <CatalogDetailPage resource={resource} permissions={session.permissions} />;
    },
  }),
]);

const routeTree = rootRoute.addChildren([
  ...chatRoutes,
  ...dedicatedRoutes,
  ...redirectRoutes,
  ...catalogRoutes,
  ...knowledgeRoutes,
  ...taskRoutes,
  ...notesRoutes,
  ...filesRoutes,
  ...docsRoutes,
  runRoute,
  finalRunRoute,
  taskRunRoute,
]);

export const router = createRouter({
  routeTree,
  basepath: cockpitBasePath(),
  trailingSlash: "never",
  defaultErrorComponent: RouteErrorPage,
});

declare module "@tanstack/react-router" {
  interface Register {
    router: typeof router;
  }
}
