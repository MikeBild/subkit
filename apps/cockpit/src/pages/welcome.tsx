import { Skeleton } from "@ui/atoms/skeleton";
import { cn } from "@ui/lib/utils";
import { type ReactNode, useEffect, useId, useState } from "react";
import { ApiError } from "@/api/client";
import { absolute } from "@/app/links";
import { loginHref } from "@/app/session";
import {
  Button,
  DataState,
  Field,
  FieldDescription,
  FieldError,
  FieldLabel,
  Input,
  SectionHeading,
  StandalonePage,
  TimezoneSelect,
} from "@/components/cockpit/patterns";
import {
  NAME_MAX,
  suggestedName,
  useWelcomeLeave,
  useWelcomePending,
  useWelcomeSession,
  useWelcomeSubmit,
  type WelcomeFailure,
  welcomeErrors,
  welcomeFailureKey,
  welcomeFailurePlace,
  workspaceSuggestion,
} from "@/features/setup";
import { useI18n } from "@/lib/i18n-context";
import { browserTimeZone } from "@/lib/timezones";

type Pending = NonNullable<ReturnType<typeof useWelcomePending>["data"]>;

function signInHref(): string {
  return loginHref({ pathname: "/cockpit", search: "" });
}

export function WelcomePage() {
  const { t } = useI18n();
  const pending = useWelcomePending();
  const missing = pending.error instanceof ApiError && pending.error.status === 401;
  const session = useWelcomeSession(missing);
  const [expired, setExpired] = useState(false);
  useEffect(() => {
    if (session.data) window.location.replace(absolute("/"));
  }, [session.data]);

  if (expired || (missing && session.isError)) {
    return (
      <StandalonePage
        title={t("welcome.expired.title")}
        lead={t("welcome.expired.body")}
        testId="welcome-expired"
      >
        <Button asChild className="w-full sm:w-auto sm:self-start">
          <a href={signInHref()} data-testid="welcome-sign-in">
            {t("welcome.expired.action")}
          </a>
        </Button>
      </StandalonePage>
    );
  }
  if (pending.data) {
    return (
      <StandalonePage title={t("welcome.title")} lead={t("welcome.lead")} testId="welcome-page">
        <WelcomeForm
          pending={pending.data}
          onExpired={() => setExpired(true)}
          onStale={() => void pending.refetch()}
        />
      </StandalonePage>
    );
  }
  if (pending.isError && !missing) {
    return (
      <StandalonePage title={t("welcome.title")} testId="welcome-failed">
        <DataState
          state="error"
          line={t("standalone.error")}
          onRetry={() => void pending.refetch()}
          testId="welcome-load-failed"
        />
      </StandalonePage>
    );
  }
  return (
    <StandalonePage
      title={t("welcome.title")}
      lead={t("welcome.lead")}
      busy
      testId="welcome-loading"
    >
      <DataState
        state="loading"
        line={t("platform.inProgress")}
        testId="welcome-loading-rows"
        skeleton={<WelcomeFormSkeleton />}
      />
    </StandalonePage>
  );
}

const WELCOME_FORM = "flex flex-col gap-8";
const WELCOME_GROUP = "flex flex-col gap-5";

export function FieldSkeleton({ className }: { className?: string }) {
  return (
    <div aria-hidden className={cn("flex flex-col gap-2", className)} data-slot="field-skeleton">
      <Skeleton className="h-3.5 w-28" />
      <Skeleton className="h-10 w-full rounded-control" />
      <span className="flex h-5 items-center">
        <Skeleton className="h-3.5 w-56" />
      </span>
    </div>
  );
}

export function WelcomeFormSkeleton() {
  const { t } = useI18n();
  return (
    <div className={WELCOME_FORM} data-slot="welcome-form-skeleton">
      <section className={WELCOME_GROUP}>
        <div className="flex flex-col gap-1">
          <SectionHeading>{t("welcome.group.you")}</SectionHeading>
        </div>
        <FieldSkeleton />
        <FieldSkeleton />
        <FieldSkeleton />
      </section>
      <Skeleton className="h-10 w-full rounded-control sm:w-40" />
      <span aria-hidden className="flex h-4 items-center">
        <Skeleton className="h-3 w-64" />
      </span>
    </div>
  );
}

export function WelcomeForm({
  pending,
  onExpired,
  onStale,
}: {
  pending: Pending;
  onExpired(): void;
  onStale(): void;
}) {
  const { t } = useI18n();
  const id = useId();
  const [name, setName] = useState(() => suggestedName(pending));
  const [ownWorkspace, setOwnWorkspace] = useState<string | null>(null);
  const [timezone, setTimezone] = useState(browserTimeZone);
  const [checked, setChecked] = useState(false);
  const [failure, setFailure] = useState<WelcomeFailure | null>(null);
  const profile = {
    name,
    workspace:
      ownWorkspace ??
      workspaceSuggestion(name, (shown) => t("welcome.workspaceDefault", { name: shown })),
    timezone,
  };
  const errors = checked ? welcomeErrors(profile) : {};
  const submit = useWelcomeSubmit({
    csrfToken: pending.csrf_token,
    onSuccess: (redirectTo) => window.location.assign(redirectTo),
    onExpired,
    onStale,
    onFailure: setFailure,
  });
  const leave = useWelcomeLeave((endSessionUrl) =>
    window.location.assign(endSessionUrl ?? signInHref()),
  );
  const busy = submit.isPending || submit.isSuccess || leave.isPending;
  const place = failure ? welcomeFailurePlace(failure) : null;
  const timezoneError =
    errors.timezone ?? (place === "timezone" ? ("welcome.timezoneError" as const) : undefined);
  return (
    <form
      className={WELCOME_FORM}
      data-testid="welcome-form"
      onSubmit={(event) => {
        event.preventDefault();
        if (busy) return;
        setChecked(true);
        setFailure(null);
        const invalid = Object.keys(welcomeErrors(profile))[0];
        if (invalid) {
          document.getElementById(`${id}-${invalid}`)?.focus();
          return;
        }
        submit.mutate(profile);
      }}
    >
      <WelcomeGroup title={t("welcome.group.you")} testId="welcome-group-you">
        <Field data-invalid={errors.name ? true : undefined}>
          <FieldLabel htmlFor={`${id}-name`}>{t("welcome.name")}</FieldLabel>
          <Input
            id={`${id}-name`}
            value={name}
            maxLength={NAME_MAX}
            autoComplete="name"
            disabled={busy}
            aria-invalid={errors.name ? true : undefined}
            aria-describedby={`${id}-name-note`}
            onChange={(event) => setName(event.target.value)}
            data-testid="welcome-name"
          />
          {errors.name ? (
            <FieldError id={`${id}-name-note`} data-testid="welcome-name-error">
              {t(errors.name)}
            </FieldError>
          ) : (
            <FieldDescription id={`${id}-name-note`}>{t("welcome.nameHelp")}</FieldDescription>
          )}
        </Field>
        <Field data-invalid={errors.workspace ? true : undefined}>
          <FieldLabel htmlFor={`${id}-workspace`}>{t("welcome.workspace")}</FieldLabel>
          <Input
            id={`${id}-workspace`}
            value={profile.workspace}
            maxLength={NAME_MAX}
            autoComplete="organization"
            disabled={busy}
            aria-invalid={errors.workspace ? true : undefined}
            aria-describedby={`${id}-workspace-note`}
            onChange={(event) => setOwnWorkspace(event.target.value)}
            data-testid="welcome-workspace"
          />
          {errors.workspace ? (
            <FieldError id={`${id}-workspace-note`} data-testid="welcome-workspace-error">
              {t(errors.workspace)}
            </FieldError>
          ) : (
            <FieldDescription id={`${id}-workspace-note`}>
              {t("welcome.workspaceHelp")}
            </FieldDescription>
          )}
        </Field>
        <Field data-invalid={timezoneError ? true : undefined}>
          <FieldLabel htmlFor={`${id}-timezone`}>{t("welcome.timezone")}</FieldLabel>
          <TimezoneSelect
            id={`${id}-timezone`}
            value={timezone}
            onChange={setTimezone}
            label={t("welcome.timezone")}
            disabled={busy}
            invalid={Boolean(timezoneError)}
            describedBy={`${id}-timezone-note`}
            testId="welcome-timezone"
          />
          {timezoneError ? (
            <FieldError id={`${id}-timezone-note`} data-testid="welcome-timezone-error">
              {t(timezoneError)}
            </FieldError>
          ) : (
            <FieldDescription id={`${id}-timezone-note`}>
              {t("welcome.timezoneHelp")}
            </FieldDescription>
          )}
        </Field>
      </WelcomeGroup>
      {failure && place !== "timezone" && (
        <FieldError role="alert">{t(welcomeFailureKey(failure))}</FieldError>
      )}
      <Button
        className="w-full sm:w-auto sm:self-start"
        pending={submit.isPending}
        disabled={busy}
        data-testid="welcome-submit"
        type="submit"
      >
        {t(submit.isPending ? "welcome.submitting" : "welcome.submit")}
      </Button>
      <div className="flex flex-col gap-3">
        <p className="text-xs text-muted-foreground" data-testid="welcome-identity">
          {t("welcome.signedIn", { email: pending.email })}
          {" · "}
          <button
            type="button"
            disabled={busy}
            onClick={() => leave.mutate()}
            className="font-medium text-foreground underline underline-offset-2 disabled:opacity-60"
            data-testid="welcome-sign-out"
          >
            {t("welcome.signOut")}
          </button>
        </p>
      </div>
    </form>
  );
}

function WelcomeGroup({
  title,
  lead,
  testId,
  children,
}: {
  title: string;
  lead?: string;
  testId: string;
  children: ReactNode;
}) {
  return (
    <section className={WELCOME_GROUP} data-testid={testId}>
      <div className="flex flex-col gap-1">
        <SectionHeading>{title}</SectionHeading>
        {lead ? <p className="text-sm leading-5 text-muted-foreground">{lead}</p> : null}
      </div>
      {children}
    </section>
  );
}
