import { ErrorNotice } from "@ui/molecules/error-notice";
import { type ReactNode, useEffect, useRef, useState } from "react";
import {
  Button,
  ChatCard,
  Checkbox,
  ContextHelp,
  Field,
  FieldDescription,
  FieldLabel,
  Input,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  Textarea,
} from "@/components/cockpit/patterns";
import { useI18n } from "@/lib/i18n-context";
import { LabelText } from "@/lib/machine-label";
import { useNow } from "@/lib/use-now";
import {
  type ChatForm,
  formFieldLabel,
  formInputKind,
  formValues,
  initialFieldValue,
} from "../model/form";

export function ChatFormCard({
  form,
  busy,
  locked = false,
  error,
  onAnswer,
  testId,
  title,
  submitLabel,
}: {
  form: ChatForm;
  busy: boolean;
  locked?: boolean;
  error: boolean;
  onAnswer: (id: string, output: Record<string, unknown>) => void;
  testId: string;
  title?: ReactNode;
  submitLabel?: string;
}) {
  const { t, locale } = useI18n();
  const fieldLabels: Record<string, string> = {
    linkedin: t("chat.form.linkedin"),
    period_end: t("chat.form.periodEnd"),
    ga4_property: t("chat.form.analytics"),
    github_owner: t("chat.form.githubOwner"),
    github_repositories: t("chat.form.repositories"),
    search_console_site: t("chat.form.searchSite"),
  };
  const fieldWords: Record<string, string> = {
    email: t("chat.form.word.email"),
    recipient: t("chat.form.word.recipient"),
    sender: t("chat.form.word.sender"),
    name: t("chat.form.word.name"),
    subject: t("chat.form.word.subject"),
    message: t("chat.form.word.message"),
    date: t("chat.form.word.date"),
    start: t("chat.form.word.start"),
    end: t("chat.form.word.end"),
    period: t("chat.form.word.period"),
    url: t("chat.form.word.url"),
    id: t("chat.form.word.id"),
    phone: t("chat.form.word.phone"),
    address: t("chat.form.word.address"),
    company: t("chat.form.word.company"),
    amount: t("chat.form.word.amount"),
    currency: t("chat.form.word.currency"),
    title: t("chat.form.word.title"),
    description: t("chat.form.word.description"),
    report: t("chat.form.word.report"),
    days: t("chat.form.word.days"),
    count: t("chat.form.word.count"),
    owner: t("chat.form.word.owner"),
    token: t("chat.form.word.token"),
    password: t("chat.form.word.password"),
    key: t("chat.form.word.key"),
    time: t("chat.form.word.time"),
    language: t("chat.form.word.language"),
    note: t("chat.form.word.note"),
    topic: t("chat.form.word.topic"),
  };
  const runQuestion = /^Workflow ".+" needs the following inputs? to run:$/.test(form.question);
  const question = runQuestion ? t("chat.form.runQuestion") : form.question;
  const [values, setValues] = useState<Record<string, string | boolean | string[]>>({});
  const now = useNow();
  const initialized = useRef<string | null>(null);
  useEffect(() => {
    if (initialized.current === form.id) return;
    initialized.current = form.id;
    setValues(
      Object.fromEntries(form.fields.map((field) => [field.name, initialFieldValue(field)])),
    );
  }, [form]);
  const expired = !Number.isFinite(Date.parse(form.expiresAt)) || Date.parse(form.expiresAt) <= now;
  const inactive = busy || expired || locked;
  const output = formValues(form, values);
  const set = (name: string, value: string | boolean | string[]) =>
    setValues((current) => ({ ...current, [name]: value }));
  const secretHint = t(
    form.intentKind === "save_connector_draft" ? "common.storedEncrypted" : "chat.form.secretHint",
  );
  return (
    <ChatCard
      testId={testId}
      title={
        title ?? (
          <span className="flex items-center gap-1">
            {t("chat.form.title")}
            {runQuestion ? (
              <ContextHelp label={t("chat.form.title")} testId={`${testId}-help`}>
                {t("chat.form.runQuestionHelp")}
              </ContextHelp>
            ) : null}
          </span>
        )
      }
      line={question}
      secondary={
        <Button
          data-testid={`${testId}-cancel`}
          variant="outline"
          disabled={inactive}
          onClick={() => onAnswer(form.id, { declined: true })}
        >
          {t("chat.form.cancel")}
        </Button>
      }
      action={
        <Button
          data-testid={`${testId}-submit`}
          disabled={inactive || output === null}
          onClick={() => output && onAnswer(form.id, { values: output })}
        >
          {busy ? t("chat.decision.processing") : (submitLabel ?? t("chat.form.submit"))}
        </Button>
      }
    >
      {form.fields.map((field, fieldIndex) => {
        const kind = formInputKind(field);
        return (
          <Field key={field.name}>
            <FieldLabel htmlFor={`${testId}-${field.name}`}>
              <LabelText label={formFieldLabel(field, fieldLabels, fieldWords, locale)} />
              {field.required ? " *" : ""}
            </FieldLabel>
            {kind === "checkbox" ? (
              <Checkbox
                data-testid={`${testId}-field-${fieldIndex}`}
                id={`${testId}-${field.name}`}
                disabled={inactive}
                checked={values[field.name] === true}
                onCheckedChange={(checked) => set(field.name, checked === true)}
              />
            ) : kind === "select" ? (
              <Select
                disabled={inactive}
                value={String(values[field.name] ?? "")}
                onValueChange={(value) => set(field.name, value)}
              >
                <SelectTrigger
                  data-testid={`${testId}-field-${fieldIndex}`}
                  id={`${testId}-${field.name}`}
                >
                  <SelectValue placeholder={t("chat.choice.select")} />
                </SelectTrigger>
                <SelectContent>
                  {field.options?.map((option, optionIndex) =>
                    typeof option === "object" ? (
                      <SelectItem
                        data-testid={`${testId}-field-${fieldIndex}-option-${optionIndex}`}
                        key={option.value}
                        value={option.value}
                      >
                        {option.label}
                      </SelectItem>
                    ) : null,
                  )}
                </SelectContent>
              </Select>
            ) : kind === "multi" ? (
              <div className="flex flex-col gap-2">
                {field.options?.map((option, optionIndex) =>
                  typeof option === "string" ? (
                    <label key={option} htmlFor={`${testId}-${field.name}-${option}`}>
                      <Checkbox
                        data-testid={`${testId}-field-${fieldIndex}-option-${optionIndex}`}
                        id={`${testId}-${field.name}-${option}`}
                        disabled={inactive}
                        checked={
                          Array.isArray(values[field.name]) &&
                          (values[field.name] as string[]).includes(option)
                        }
                        onCheckedChange={(checked) => {
                          const previous = Array.isArray(values[field.name])
                            ? (values[field.name] as string[])
                            : [];
                          set(
                            field.name,
                            checked === true
                              ? [...previous, option]
                              : previous.filter((v) => v !== option),
                          );
                        }}
                      />{" "}
                      {option}
                    </label>
                  ) : null,
                )}
              </div>
            ) : kind === "textarea" ? (
              <Textarea
                data-testid={`${testId}-field-${fieldIndex}`}
                id={`${testId}-${field.name}`}
                disabled={inactive}
                value={String(values[field.name] ?? "")}
                placeholder={field.placeholder}
                onChange={(e) => set(field.name, e.target.value)}
              />
            ) : kind === "secret" ? (
              <Input
                data-testid={`${testId}-field-${fieldIndex}`}
                id={`${testId}-${field.name}`}
                type="password"
                autoComplete="new-password"
                spellCheck={false}
                disabled={inactive}
                value={String(values[field.name] ?? "")}
                placeholder={field.placeholder}
                onChange={(e) => set(field.name, e.target.value)}
              />
            ) : (
              <Input
                data-testid={`${testId}-field-${fieldIndex}`}
                id={`${testId}-${field.name}`}
                type={kind === "number" ? "number" : "text"}
                disabled={inactive}
                value={String(values[field.name] ?? "")}
                placeholder={field.placeholder}
                onChange={(e) => set(field.name, e.target.value)}
              />
            )}
            {kind === "secret" && (
              <FieldDescription data-testid={`${testId}-field-${fieldIndex}-hint`}>
                {secretHint}
              </FieldDescription>
            )}
          </Field>
        );
      })}
      {expired && <p className="text-sm text-muted-foreground">{t("chat.decision.expired")}</p>}
      {error && (
        <ErrorNotice
          kind="unknown"
          technical={false}
          title={t("chat.decision.failed")}
          body={t("chat.decision.failedBody")}
        />
      )}
    </ChatCard>
  );
}
