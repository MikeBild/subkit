import { type QueryClient, useQuery, useQueryClient } from "@tanstack/react-query";
import type { MarkdownRefs } from "@ui/organisms/markdown-editor";
import { BookOpen, FileText, Sparkles } from "lucide-react";
import { type ApiResponse, apiCall } from "@/api/call";
import { listIntakeClips, listIntakeProposals } from "@/api/intake";
import { useOptionalSession } from "@/app/session-context";
import { useI18n } from "@/lib/i18n-context";

export const KEYS = {
  entries: ["intake", "clips", "all"] as const,
  proposals: ["intake", "proposals"] as const,
  sources: ["catalog", "knowledge", "kn"] as const,
  skills: ["catalog", "skills", "kn"] as const,
  files: ["catalog", "files", "kn"] as const,
  source: (id: string) => ["knowledge-source", id] as const,
  skill: (id: string) => ["skill", id] as const,
  file: (id: string) => ["file", id] as const,
  entry: (id: string) => ["intake", "clip", id] as const,
};

const PAGE = 100;
const MAX_PAGES = 20;

export async function allPages<T>(
  load: (offset: number) => Promise<{ items: T[]; total: number }>,
): Promise<{ items: T[]; total: number; truncated: boolean }> {
  const first = await load(0);
  const items = [...first.items];
  for (let page = 1; items.length < first.total && page < MAX_PAGES; page++) {
    const next = await load(items.length);
    if (next.items.length === 0) break;
    items.push(...next.items);
  }
  return { items, total: first.total, truncated: items.length < first.total };
}

export function useEntries() {
  return useQuery({ queryKey: KEYS.entries, queryFn: () => listIntakeClips() });
}

export function useProposals() {
  return useQuery({ queryKey: KEYS.proposals, queryFn: () => listIntakeProposals() });
}

export function useSources(enabled = true, search = "") {
  return useQuery({
    queryKey: search ? [...KEYS.sources, search] : KEYS.sources,
    enabled,
    queryFn: () =>
      allPages((offset) =>
        apiCall("get", "/v1/knowledge-sources", {
          query: { limit: PAGE, offset, ...(search ? { q: search } : {}) },
        }),
      ),
  });
}

export function useSkills(search = "", enabled = true) {
  return useQuery({
    queryKey: search ? [...KEYS.skills, search] : KEYS.skills,
    enabled,
    queryFn: () =>
      allPages<ApiResponse<"/v1/skills", "get">["items"][number]>((offset) =>
        apiCall("get", "/v1/skills", {
          query: {
            view: "summary",
            limit: PAGE,
            offset,
            ...(search.trim() ? { q: search.trim() } : {}),
          },
        }),
      ),
  });
}

export function useFiles(enabled = true) {
  return useQuery({
    queryKey: KEYS.files,
    enabled,
    queryFn: () =>
      allPages((offset) => apiCall("get", "/v1/files", { query: { limit: PAGE, offset } })),
  });
}

export function useMarkdownRefs(): MarkdownRefs {
  const { t } = useI18n();
  const permissions = useOptionalSession()?.permissions ?? [];
  const files = useFiles(permissions.includes("file:read"));
  const skills = useSkills("", permissions.includes("skill:read"));
  const sources = useSources(permissions.includes("knowledge:read"));
  return {
    search: t("kn.refs.search"),
    hint: t("markdown.hint"),
    groups: [
      {
        prefix: "attachment",
        label: t("kn.refs.files"),
        icon: FileText,
        names: (files.data?.items ?? []).map((f) => f.reference ?? f.slug ?? f.filename),
      },
      {
        prefix: "skill",
        label: t("kn.refs.skills"),
        icon: Sparkles,
        names: (skills.data?.items ?? []).map((s) => s.slug ?? s.title),
      },
      {
        prefix: "source",
        label: t("kn.refs.sources"),
        icon: BookOpen,
        names: (sources.data?.items ?? []).map((s) => s.slug),
      },
    ],
  };
}

export function refreshKnowledge(client: QueryClient): Promise<unknown> {
  return Promise.all([
    client.invalidateQueries({ queryKey: ["intake"] }),
    client.invalidateQueries({ queryKey: ["catalog"] }),
    client.invalidateQueries({ queryKey: ["attention"] }),
  ]);
}

export function useRefreshKnowledge() {
  const client = useQueryClient();
  return () => refreshKnowledge(client);
}
