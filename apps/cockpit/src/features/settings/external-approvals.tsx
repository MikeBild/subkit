import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { apiCall } from "@/api/call";
import { Button } from "@/components/cockpit/patterns";
import { useI18n } from "@/lib/i18n-context";

const path = "/v1/workspace/approval-rules";
const read = () => apiCall("get", path, {});
type View = Awaited<ReturnType<typeof read>>;
type Rule = View["rules"][number];
type Target = Omit<Rule, "mode">;

export function ExternalApprovals({ tenant }: { tenant: string }) {
  const { t } = useI18n();
  const key = ["external-approvals", tenant];
  const client = useQueryClient();
  const query = useQuery({ queryKey: key, queryFn: read });
  const [draft, setDraft] = useState<{ revision: number; rules: Rule[]; adopt: string[] } | null>(
    null,
  );
  const [manual, setManual] = useState<Record<string, string>>({});
  const [extra, setExtra] = useState<Record<string, string[]>>({});
  const [search, setSearch] = useState("");
  const [toolsByConnector, setToolsByConnector] = useState<Record<string, string[]>>({});
  const inspect = useMutation({
    mutationFn: (id: string) =>
      apiCall("post", "/v1/connectors/{id}/mcp/inspect", { path: { id } }),
    onSuccess: (data) =>
      setToolsByConnector((previous) => ({
        ...previous,
        [data.connector_id]: [
          ...data.tools.map((tool) => tool.name),
          ...(data.capabilities?.resources
            ? ["resources/list", "resources/templates/list", "resources/read"]
            : []),
          ...(data.capabilities?.prompts ? ["prompts/list", "prompts/get"] : []),
        ],
      })),
  });
  const [selectLegacy, setSelectLegacy] = useState(false);
  const save = useMutation({
    mutationFn: (body: NonNullable<typeof draft>) =>
      apiCall("put", path, { body: { ...body, expected_tenant_id: tenant } }),
    onSuccess: (view) => {
      client.setQueryData(key, view);
      setDraft(null);
      setSelectLegacy(false);
    },
  });
  const view = query.data?.tenant_id === tenant ? query.data : undefined;
  if (!view)
    return (
      <p role="status">
        {query.isError ? t("workspace.approvals.loadFailed") : t("workspace.approvals.loading")}
      </p>
    );
  const current = draft ?? { revision: view.revision, rules: view.rules, adopt: [] };
  const row = (label: string, target: Target) => {
    const matches = (r: Rule) =>
      r.area === target.area &&
      r.connector_id === target.connector_id &&
      r.operation === target.operation;
    const selected = current.rules.find(matches);
    const parents = [
      ...(target.operation ? [{ ...target, operation: null }] : []),
      ...(target.connector_id ? [{ ...target, connector_id: null, operation: null }] : []),
      { area: "workspace", connector_id: null, operation: null },
    ];
    const inherited = parents
      .map((parent) =>
        current.rules.find(
          (r) =>
            r.area === parent.area &&
            r.connector_id === parent.connector_id &&
            r.operation === parent.operation,
        ),
      )
      .find(Boolean);
    const standard =
      inherited?.mode === "allow" && target.area !== "workspace"
        ? t("workspace.approvals.inheritAllow")
        : t("workspace.approvals.inheritAsk");
    return (
      <label key={label} className="flex items-center justify-between gap-4 border-b py-2">
        <span className="break-all">{label}</span>
        <select
          className="rounded-md border bg-background px-2 py-1 text-sm"
          aria-label={label}
          disabled={save.isPending}
          value={selected?.mode ?? "default"}
          onChange={(e) => {
            const rules = current.rules.filter((r) => !matches(r));
            const mode = e.target.value;
            if (mode === "allow" || mode === "ask") rules.push({ ...target, mode });
            setDraft({ ...current, rules });
          }}
        >
          <option value="default">{standard}</option>
          <option value="ask">{t("workspace.approvals.ask")}</option>
          <option value="allow">{t("workspace.approvals.allow")}</option>
        </select>
      </label>
    );
  };
  return (
    <section className="mt-6 space-y-3">
      <h2 className="text-base font-semibold">{t("workspace.approvals.title")}</h2>
      <p className="text-sm text-muted-foreground">{t("workspace.approvals.help")}</p>
      <input
        className="w-full rounded-md border bg-background px-3 py-2 text-sm"
        type="search"
        aria-label={t("workspace.approvals.search")}
        placeholder={t("workspace.approvals.searchPlaceholder")}
        value={search}
        onChange={(e) => setSearch(e.target.value)}
      />
      {row(t("workspace.approvals.workspace"), {
        area: "workspace",
        connector_id: null,
        operation: null,
      })}
      {view.areas.map((area) => (
        <div key={area}>
          {row(
            (
              {
                postgres: "SQL",
                local_browser: t("workspace.approvals.browser"),
                local_files: t("workspace.approvals.files"),
                local_computer: t("workspace.approvals.computer"),
              } as Record<string, string>
            )[area] ?? area.toUpperCase(),
            { area, connector_id: null, operation: null },
          )}
          {view.catalog
            .filter((c) => c.area === area)
            .map((c) => {
              const term = search.trim().toLowerCase();
              const all = c.name.toLowerCase().includes(term);
              const ops = [
                ...new Set([
                  ...c.operations,
                  ...(extra[c.id] ?? []),
                  ...(toolsByConnector[c.id] ?? []),
                ]),
              ]
                .sort()
                .filter((op) => all || op.toLowerCase().includes(term));
              if (!all && !ops.length) return null;
              return (
                <details key={c.id} open={term ? true : undefined} className="pl-3">
                  <summary className="cursor-pointer py-2 text-sm font-medium">
                    {c.name} · {t(`apps.environment.${c.environment}`)}
                  </summary>
                  {view.legacy.some((r) => r.id === c.id) && (
                    <label className="flex items-center gap-2 text-sm">
                      <input
                        type="checkbox"
                        disabled={save.isPending}
                        checked={current.adopt.includes(c.id)}
                        onChange={(e) =>
                          setDraft({
                            ...current,
                            adopt: e.target.checked
                              ? [...current.adopt, c.id]
                              : current.adopt.filter((id) => id !== c.id),
                          })
                        }
                      />
                      {t("workspace.approvals.adoptConnector")}
                    </label>
                  )}
                  {row(t("workspace.approvals.connector"), {
                    area,
                    connector_id: c.id,
                    operation: null,
                  })}
                  {area === "http" && (
                    <div className="flex flex-wrap items-center gap-2 py-2">
                      <input
                        className="min-w-48 flex-1 rounded-md border bg-background px-2 py-1 text-sm"
                        aria-label={t("workspace.approvals.httpTarget")}
                        placeholder={`POST ${c.origin ?? "https://example.com"}/…`}
                        value={manual[c.id] ?? ""}
                        onChange={(e) => setManual({ ...manual, [c.id]: e.target.value })}
                      />
                      <Button
                        variant="outline"
                        size="sm"
                        type="button"
                        disabled={!manual[c.id]?.trim()}
                        onClick={() => {
                          const value = manual[c.id]!.trim();
                          setExtra({ ...extra, [c.id]: [...(extra[c.id] ?? []), value] });
                          setManual({ ...manual, [c.id]: "" });
                        }}
                      >
                        {t("workspace.approvals.add")}
                      </Button>
                    </div>
                  )}
                  {area === "mcp" && (
                    <Button
                      variant="outline"
                      size="sm"
                      type="button"
                      disabled={inspect.isPending}
                      onClick={() => inspect.mutate(c.id)}
                    >
                      {t("workspace.approvals.loadTools")}
                    </Button>
                  )}
                  {inspect.isError && inspect.variables === c.id && (
                    <p role="alert">{t("workspace.approvals.toolsFailed")}</p>
                  )}
                  {ops.map((op) => row(op, { area, connector_id: c.id, operation: op }))}
                </details>
              );
            })}
        </div>
      ))}
      {view.legacy.length > 0 && (
        <>
          <label>
            <input
              type="checkbox"
              checked={selectLegacy}
              disabled={save.isPending}
              onChange={(e) => {
                setSelectLegacy(e.target.checked);
                if (!e.target.checked && draft) setDraft({ ...draft, adopt: [] });
              }}
            />{" "}
            {t("workspace.approvals.adopt")}
          </label>
          {selectLegacy && (
            <fieldset disabled={save.isPending}>
              <Button
                variant="outline"
                size="sm"
                type="button"
                onClick={() =>
                  setDraft({
                    ...current,
                    adopt:
                      current.adopt.length === view.legacy.length
                        ? []
                        : view.legacy.map((r) => r.id),
                  })
                }
              >
                {current.adopt.length === view.legacy.length
                  ? t("workspace.approvals.clear")
                  : t("workspace.approvals.all")}
              </Button>
              {view.legacy.map((r) => (
                <label key={r.id} className="block">
                  <input
                    type="checkbox"
                    checked={current.adopt.includes(r.id)}
                    onChange={(e) =>
                      setDraft({
                        ...current,
                        adopt: e.target.checked
                          ? [...current.adopt, r.id]
                          : current.adopt.filter((id) => id !== r.id),
                      })
                    }
                  />{" "}
                  {r.name} ·{" "}
                  {r.kind === "task"
                    ? t("workspace.approvals.task")
                    : r.kind === "workflow"
                      ? t("scope.workflow")
                      : t("scope.connector")}
                </label>
              ))}
            </fieldset>
          )}
        </>
      )}
      <Button
        size="sm"
        type="button"
        disabled={!draft || save.isPending}
        onClick={() => draft && save.mutate(draft)}
      >
        {t("workspace.approvals.save")}
        {current.adopt.length ? ` (${current.adopt.length})` : ""}
      </Button>
      {save.isSuccess && !draft && <p role="status">{t("workspace.approvals.saved")}</p>}
      {save.isError && (
        <p role="alert">
          {t("workspace.approvals.saveFailed")}{" "}
          <Button
            variant="outline"
            size="sm"
            type="button"
            onClick={() => {
              setDraft(null);
              save.reset();
              void query.refetch();
            }}
          >
            {t("workspace.approvals.reload")}
          </Button>
        </p>
      )}
    </section>
  );
}
