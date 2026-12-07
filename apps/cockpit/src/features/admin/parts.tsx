import { Skeleton } from "@ui/atoms/skeleton";
import type { ReactNode } from "react";
import {
  CollapsibleSection,
  ContextHelp,
  DataState,
  Field,
  FieldDescription,
  FieldLabel,
  Section,
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectTrigger,
  SelectValue,
  SummaryLine,
} from "@/components/cockpit/patterns";
import { queryView } from "@/components/failure-state";
import { useI18n } from "@/lib/i18n-context";
import { LabelText } from "@/lib/machine-label";
import {
  builtinRoleDescription,
  type Envelope,
  type RoleItem,
  type UserItem,
  useRoleDetail,
} from "./data";
import {
  permissionGroups,
  permissionLabel,
  roleChange,
  roleChangeNotes,
  roleName,
} from "./model/admin-model";
import { personEmailText } from "./model/apps-model";

export function SectionList<T>({
  name,
  resource,
  query,
  emptyLine,
  emptyAction,
  summary,
  help,
  children,
}: {
  name: string;
  resource: string;
  query: Parameters<typeof queryView<Envelope<T>>>[0] & { refetch(): unknown };
  emptyLine: string;
  emptyAction?: ReactNode;
  summary?: ReactNode;
  help?: ReactNode;
  children: ReactNode;
}) {
  const { t } = useI18n();
  const view = queryView(query, (data) => data.items.length === 0);
  if (view === "loading")
    return (
      <div className="flex flex-col gap-3" data-testid={`${name}-loading`} data-state="loading">
        {summary === undefined ? null : (
          <SummaryLine text="" loading testId={`${name}-summary-loading`} />
        )}
        {children}
      </div>
    );
  if (view === "error")
    return (
      <DataState
        state="error"
        line={t("resource.loadFailed", { resource })}
        onRetry={() => void query.refetch()}
        testId={`${name}-load-failed`}
      />
    );
  if (view === "empty")
    return (
      <DataState state="empty" line={emptyLine} action={emptyAction} testId={`${name}-empty`} />
    );
  if (!summary) return children;
  return (
    <div className="flex flex-col gap-3">
      <SummaryLine text={summary} help={help} testId={`${name}-summary`} />
      {children}
    </div>
  );
}

export function ChoiceField({
  label,
  help,
  value,
  onChange,
  placeholder,
  options,
  testId,
  description,
  byIndex = false,
}: {
  label: string;
  help?: string;
  value: string;
  onChange(value: string): void;
  placeholder?: string;
  options: readonly { value: string; label: ReactNode }[];
  testId: string;
  description?: string;
  byIndex?: boolean;
}) {
  return (
    <Field>
      <FieldLabel className="flex items-center gap-1">
        {label}
        {help ? (
          <ContextHelp label={label} testId={`${testId}-help`}>
            {help}
          </ContextHelp>
        ) : null}
      </FieldLabel>
      <Select value={value} onValueChange={onChange}>
        <SelectTrigger className="w-full" data-testid={testId} aria-label={label}>
          <SelectValue placeholder={placeholder} />
        </SelectTrigger>
        <SelectContent>
          <SelectGroup>
            {options.map((option, index) => (
              <SelectItem
                key={option.value}
                value={option.value}
                data-testid={`${testId}-${byIndex ? index : option.value}`}
              >
                {option.label}
              </SelectItem>
            ))}
          </SelectGroup>
        </SelectContent>
      </Select>
      {description ? <FieldDescription>{description}</FieldDescription> : null}
    </Field>
  );
}

const CONSEQUENCE_LIMIT = 6;
const PERMISSION_LIST = "grid gap-0.5 text-sm";
const PERMISSION_GROUPS = "flex flex-col gap-3";
const LINE_WIDTHS = ["w-48", "w-36", "w-56", "w-40", "w-32"] as const;

export function PermissionListSkeleton({ rows = 4 }: { rows?: number }) {
  return (
    <ul aria-hidden className={PERMISSION_LIST} data-slot="permission-list-skeleton">
      {Array.from({ length: rows }, (_, index) => (
        <li key={index} className="flex h-5 items-center">
          <Skeleton className={`h-4 ${LINE_WIDTHS[index % LINE_WIDTHS.length]}`} />
        </li>
      ))}
    </ul>
  );
}

export function PermissionGroupsSkeleton({ groups = 3 }: { groups?: number }) {
  return (
    <div aria-hidden className={PERMISSION_GROUPS} data-slot="permission-groups-skeleton">
      {Array.from({ length: groups }, (_, index) => (
        <div key={index} className="flex h-8 items-center gap-1.5">
          <Skeleton className="size-4" />
          <Skeleton className={`h-5 ${LINE_WIDTHS[index % LINE_WIDTHS.length]}`} />
        </div>
      ))}
    </div>
  );
}

export function PermissionList({
  permissions,
  limit,
  testId,
}: {
  permissions: readonly string[];
  limit?: number;
  testId: string;
}) {
  const { t } = useI18n();
  const shown = limit === undefined ? permissions : permissions.slice(0, limit);
  const more = permissions.length - shown.length;
  return (
    <ul className={PERMISSION_LIST} data-testid={testId}>
      {shown.map((permission) => (
        <li key={permission}>
          <LabelText label={permissionLabel(permission, t)} />
        </li>
      ))}
      {more > 0 ? (
        <li className="text-muted-foreground">
          {t("people.change.more", { count: String(more) })}
        </li>
      ) : null}
    </ul>
  );
}

export function PermissionGroups({
  permissions,
  testId,
}: {
  permissions: readonly string[];
  testId: string;
}) {
  const { t } = useI18n();
  const groups = permissionGroups(permissions, t);
  return (
    <div className={PERMISSION_GROUPS} data-testid={testId}>
      {groups.map((group) => (
        <CollapsibleSection
          key={group.key}
          label={group.area.text}
          count={group.items.length}
          testId={`${testId}-${group.key}`}
        >
          <ul className="grid gap-0.5 text-sm">
            {group.items.map((item) => (
              <li key={item.text}>
                <LabelText label={item} />
              </li>
            ))}
          </ul>
        </CollapsibleSection>
      ))}
    </div>
  );
}

export function RoleChangeConsequence({
  user,
  to,
  isSelf,
  roles,
}: {
  user: UserItem;
  to: string;
  isSelf: boolean;
  roles: readonly RoleItem[] | undefined;
}) {
  const { t } = useI18n();
  const byName = (name: string | null) => roles?.find((item) => item.name === name) ?? null;
  const before = useRoleDetail(byName(user.role));
  const after = useRoleDetail(byName(to));
  const notes = roleChangeNotes({ from: user.role ?? "", to, isSelf });
  const toName = roleName(to, roles, t).text;
  const change =
    Array.isArray(before.data?.permissions) && Array.isArray(after.data?.permissions)
      ? roleChange(before.data.permissions, after.data.permissions)
      : null;
  const purpose = builtinRoleDescription(to, byName(to)?.description ?? null, t);
  return (
    <div className="flex flex-col gap-2 text-sm" data-testid="people-role-change">
      <p>{t("people.change.intro", { email: personEmailText(user, t), role: toName })}</p>
      {notes.map((note) => (
        <p key={note} className="font-medium" data-testid={`people-change-${note}`}>
          {t(`people.change.note.${note}`)}
        </p>
      ))}
      {change ? (
        <>
          {change.gained.length > 0 ? (
            <Section label={t("people.change.gains")}>
              <PermissionList
                permissions={change.gained}
                limit={CONSEQUENCE_LIMIT}
                testId="people-change-gained"
              />
            </Section>
          ) : null}
          {change.lost.length > 0 ? (
            <Section label={t("people.change.loses")}>
              <PermissionList
                permissions={change.lost}
                limit={CONSEQUENCE_LIMIT}
                testId="people-change-lost"
              />
            </Section>
          ) : null}
          {change.gained.length === 0 && change.lost.length === 0 && notes.length === 0 ? (
            <p>{t("people.change.same")}</p>
          ) : null}
        </>
      ) : purpose ? (
        <p className="text-muted-foreground">{purpose}</p>
      ) : null}
    </div>
  );
}
