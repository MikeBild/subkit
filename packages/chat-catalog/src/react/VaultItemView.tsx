import { Button } from "@ui/atoms/button";
import { KindIcon } from "@ui/atoms/kind-icon";
import { Pill } from "@ui/atoms/pill";
import { Spinner } from "@ui/atoms/spinner";
import type { EntityKind } from "@ui/lib/flow-vocabulary";
import { useI18n, useUi } from "@ui/lib/ui-context";
import { CreditCard, Eye, EyeOff } from "lucide-react";
import { createContext, useContext, useEffect, useState } from "react";
import { VaultItemView } from "../catalog/subkit.ts";
import {
  expiresWithin,
  REVEAL_SECONDS,
  type VaultItemView as VaultItem,
  VaultItemViewSchema,
  type VaultViewKind,
  vaultFields,
  vaultSummary,
} from "../catalog/vault.ts";
import { useLabels } from "./context.tsx";
import { entry } from "./registry.tsx";
import { Pending, useData } from "./subkit-components.tsx";

export type VaultRevealError = "reauth" | "forbidden" | "failed";
export type VaultRevealResult =
  | { readonly ok: true; readonly values: Readonly<Record<string, string>> }
  | { readonly ok: false; readonly error: VaultRevealError };
export type VaultReveal = (itemId: string) => Promise<VaultRevealResult>;

const VaultRevealContext = createContext<VaultReveal | null>(null);
export const VaultRevealProvider = VaultRevealContext.Provider;

type RevealState =
  | { readonly status: "masked" }
  | { readonly status: "loading" }
  | {
      readonly status: "shown";
      readonly values: Readonly<Record<string, string>>;
      readonly left: number;
    }
  | { readonly status: "error"; readonly error: VaultRevealError };

const KIND_ICON = {
  card: "coin",
  bank_account: "coin",
  api_key: "key",
  login: "lock",
  oauth: "plug",
  certificate: "approval",
  identity: "user",
  address: "user",
  note: "doc",
} as const satisfies Record<VaultViewKind, EntityKind>;

function Brand({ brand }: { brand: string | undefined }) {
  if (!brand) return null;
  return (
    <span className="inline-flex items-center gap-1 rounded-sm border bg-muted px-1.5 py-0.5 text-[11px] font-bold tracking-wide uppercase">
      <CreditCard aria-hidden className="size-3.5" />
      {brand}
    </span>
  );
}

function useReveal(item: VaultItem, reveal: VaultReveal | null) {
  const [state, setState] = useState<RevealState>({ status: "masked" });
  useEffect(() => {
    if (state.status !== "shown") return;
    const timer = setTimeout(
      () =>
        setState((current) =>
          current.status !== "shown"
            ? current
            : current.left <= 1
              ? { status: "masked" }
              : { ...current, left: current.left - 1 },
        ),
      1000,
    );
    return () => clearTimeout(timer);
  }, [state]);
  const show = () => {
    if (!reveal) return;
    setState({ status: "loading" });
    void reveal(item.id).then(
      (result) =>
        setState(
          result.ok
            ? { status: "shown", values: result.values, left: REVEAL_SECONDS }
            : { status: "error", error: result.error },
        ),
      () => setState({ status: "error", error: "failed" }),
    );
  };
  return { state, show, hide: () => setState({ status: "masked" }) };
}

export type VaultItemVariant = "card" | "row";

function Fields({ item, values }: { item: VaultItem; values: Readonly<Record<string, string>> }) {
  const { t } = useI18n();
  const labels = t.catalog.vault;
  return (
    <dl className="grid min-w-0 grid-cols-[minmax(0,7rem)_minmax(0,1fr)] gap-x-3 gap-y-1.5 text-sm">
      {vaultFields(item).map((field) => {
        const shown = field.secret ? values[field.key] : undefined;
        return (
          <div key={field.key} className="contents">
            <dt className="truncate text-muted-foreground">{labels.field[field.key]}</dt>
            <dd
              className="min-w-0 font-mono break-words [overflow-wrap:anywhere]"
              data-field={field.key}
            >
              {shown ??
                (field.secret ? (
                  <>
                    <span aria-hidden>{field.display}</span>
                    <span className="sr-only">{labels.masked}</span>
                  </>
                ) : (
                  field.display
                ))}
            </dd>
          </div>
        );
      })}
    </dl>
  );
}

function Name({ name, onOpen }: { name: string; onOpen?: (() => void) | undefined }) {
  if (!onOpen) return <span className="truncate text-sm font-semibold">{name}</span>;
  return (
    <button
      type="button"
      onClick={onOpen}
      className="truncate text-left text-sm font-semibold underline-offset-2 hover:underline focus-visible:outline-2 focus-visible:outline-ring"
    >
      {name}
    </button>
  );
}

export function VaultItemCard({
  item,
  reveal,
  variant = "card",
  onOpen,
}: {
  item: VaultItem;
  reveal?: VaultReveal | null;
  variant?: VaultItemVariant;
  onOpen?: (() => void) | undefined;
}) {
  const { t, fmt } = useI18n();
  const { now } = useUi();
  const labels = t.catalog.vault;
  const { state, show, hide } = useReveal(item, reveal ?? null);
  const values = state.status === "shown" ? state.values : {};
  const today = new Date(now()).toISOString().slice(0, 10);
  const certExpiry = item.kind === "certificate" ? item.metadata.not_after : undefined;
  const expired = certExpiry !== undefined && expiresWithin(certExpiry, today, 0);
  const soon = !expired && expiresWithin(certExpiry, today, 30);
  const lastUsed = item.lastUsedAt ? labels.lastUsed(fmt(item.lastUsedAt)) : labels.neverUsed;
  const row = variant === "row";
  const summary = row ? vaultSummary(item) : null;
  const meta = [labels.kind[item.kind], summary ?? item.description ?? item.metadata.label_hint]
    .filter(Boolean)
    .join(" · ");
  const badges = (
    <>
      {item.kind === "card" ? <Brand brand={item.metadata.brand} /> : null}
      {item.metadata.has_totp ? <Pill tone="success">{labels.field.totp}</Pill> : null}
      {expired ? (
        <Pill tone="danger">{labels.expired}</Pill>
      ) : soon ? (
        <Pill tone="warning">{labels.expiresSoon}</Pill>
      ) : null}
    </>
  );
  const button = reveal ? (
    state.status === "shown" ? (
      <Button type="button" size="sm" variant="outline" onClick={hide}>
        <EyeOff aria-hidden />
        {labels.hide}
      </Button>
    ) : (
      <Button
        type="button"
        size="sm"
        variant="outline"
        disabled={state.status === "loading"}
        onClick={show}
      >
        {state.status === "loading" ? (
          <Spinner aria-label={labels.revealing} />
        ) : (
          <Eye aria-hidden />
        )}
        {labels.reveal}
      </Button>
    )
  ) : null;
  const status = (
    <>
      <span
        className={
          row ? "shrink-0 text-xs text-muted-foreground" : "mr-auto text-xs text-muted-foreground"
        }
      >
        {state.status === "shown" ? labels.hidesIn(state.left) : lastUsed}
      </span>
      {state.status === "error" ? (
        <span role="alert" className="text-xs text-destructive-ink">
          {labels[state.error]}
        </span>
      ) : null}
    </>
  );
  const live = (
    <span className="sr-only" aria-live="polite">
      {state.status === "shown" ? labels.hidesIn(REVEAL_SECONDS) : ""}
    </span>
  );
  const scopes =
    item.kind === "oauth" && item.metadata.scopes?.length ? (
      <ul aria-label={labels.field.scopes} className="flex flex-wrap gap-1">
        {item.metadata.scopes.map((scope) => (
          <li key={scope}>
            <Pill tone="neutral">{scope}</Pill>
          </li>
        ))}
      </ul>
    ) : null;
  if (row)
    return (
      <article
        aria-label={`${labels.kind[item.kind]}: ${item.name}`}
        data-slot="vault-item"
        data-variant="row"
        data-kind={item.kind}
        data-revealed={state.status === "shown"}
        className="flex min-w-0 flex-col gap-2 px-4 py-3"
      >
        <div className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-2">
          <KindIcon kind={KIND_ICON[item.kind]} shape="circle" size="md" />
          <div className="flex min-w-0 grow basis-48 flex-col">
            <Name name={item.name} onOpen={onOpen} />
            <span className="line-clamp-2 break-words text-xs text-muted-foreground tabular-nums">
              {meta}
            </span>
          </div>
          {badges}
          {status}
          {button}
        </div>
        {state.status === "shown" ? <Fields item={item} values={values} /> : null}
        {live}
      </article>
    );
  return (
    <article
      aria-label={`${labels.kind[item.kind]}: ${item.name}`}
      data-slot="vault-item"
      data-variant="card"
      data-kind={item.kind}
      data-revealed={state.status === "shown"}
      className="flex h-full min-w-0 flex-col gap-3 rounded-panel border bg-card p-4"
    >
      <header className="flex min-w-0 items-start gap-3">
        <KindIcon kind={KIND_ICON[item.kind]} size="md" />
        <div className="flex min-w-0 flex-1 flex-col">
          <Name name={item.name} onOpen={onOpen} />
          <span className="truncate text-xs text-muted-foreground">{meta}</span>
        </div>
        {badges}
      </header>
      <Fields item={item} values={values} />
      {scopes}
      <footer className="mt-auto flex min-w-0 flex-wrap items-center gap-2">
        {status}
        {button}
      </footer>
      {live}
    </article>
  );
}

export const VaultItemViewEntry = entry(VaultItemView, ({ node, scope }) => {
  const labels = useLabels();
  const reveal = useContext(VaultRevealContext);
  const item = useData(VaultItemViewSchema, node.item, scope);
  if (!item) return <Pending label={labels.loading} />;
  return <VaultItemCard item={item} reveal={reveal} />;
});
