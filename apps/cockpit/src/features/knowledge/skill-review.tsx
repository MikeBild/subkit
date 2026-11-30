import type { components } from "@cli-core/engine-api/openapi";
import { useMutation, useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { apiCall } from "@/api/call";
import { FilePreview, RecordSheet, Section } from "@/components/cockpit/patterns";
import { Button, Label, Textarea } from "@/components/cockpit/patterns/controls";
import { skillBodyChange } from "@/features/knowledge/model";
import { FocusedDiff } from "@/features/workflows";
import { reportFailure } from "@/lib/action-failure";
import { useI18n } from "@/lib/i18n-context";

type Skill = components["schemas"]["Skill"];
export function SkillReview({
  skill,
  canPublish,
  onClose,
  onPublished,
}: {
  skill: Skill;
  canPublish: boolean;
  onClose: () => void;
  onPublished: (skill: Skill) => void;
}) {
  const { t } = useI18n();
  const draft = skill.status === "draft";
  const [example, setExample] = useState("");
  const review = useQuery({
    queryKey: ["skill-review", skill.id, skill.version],
    enabled: draft,
    queryFn: () => apiCall("get", "/v1/skills/{id}/review", { path: { id: skill.id } }),
  });
  const preview = useMutation({
    mutationFn: (compare: boolean) =>
      apiCall("post", "/v1/skills/preview", {
        body: {
          id: skill.id,
          expected_version: skill.version,
          example,
          compare_without_skill: compare,
        },
      }),
    onError: (e) => reportFailure(t("common.actionFailed"), e),
  });
  const publish = useMutation({
    mutationFn: () =>
      apiCall("post", "/v1/skills/{id}/publish", {
        path: { id: skill.id },
        body: { expected_version: skill.version },
      }),
    onSuccess: (s) => {
      onPublished(s);
      onClose();
    },
    onError: (e) => reportFailure(t("common.actionFailed"), e),
  });
  const original = review.data?.original;
  const comparisonText = (s: Skill) =>
    [
      s.title,
      s.description ?? "",
      t(
        s.applies_to === "both"
          ? "kn.skills.scope.both"
          : s.applies_to === "chat"
            ? "kn.skills.scope.chat"
            : "kn.skills.scope.drafts",
      ),
      s.body,
      ...s.examples,
    ].join("\n");
  return (
    <RecordSheet
      open
      onOpenChange={(v) => {
        if (!v) onClose();
      }}
      title={skill.title}
      testId="skill-review"
      closeTestId="skill-review-close"
      action={
        draft && canPublish ? (
          <Button
            data-testid="skill-review-publish"
            disabled={
              !review.data ||
              review.data.conflict ||
              review.data.draft.version !== skill.version ||
              publish.isPending
            }
            onClick={() => publish.mutate()}
          >
            {t("kn.turnOn")}
          </Button>
        ) : undefined
      }
    >
      {draft && review.isError && (
        <Button variant="outline" onClick={() => void review.refetch()}>
          {t("kn.retry")}
        </Button>
      )}
      {review.data?.conflict && <p role="alert">{t("kn.skills.originalChanged")}</p>}
      <Section label={t("kn.skills.reviewVersion", { n: skill.version })}>
        {original ? (
          <FocusedDiff
            rows={skillBodyChange(comparisonText(original), comparisonText(skill))}
            testId="skill-review-diff"
          />
        ) : (
          <FilePreview mimeType="text/markdown" name="" text={skill.body} />
        )}
      </Section>
      <Section label={t("kn.skills.tryExample")}>
        <Label htmlFor="skill-example">{t("kn.skills.sample")}</Label>
        <Textarea
          id="skill-example"
          value={example}
          maxLength={16000}
          disabled={preview.isPending}
          onChange={(e) => {
            setExample(e.target.value);
            preview.reset();
          }}
        />
        <div className="mt-2 flex flex-wrap gap-2">
          <Button
            variant="outline"
            disabled={!example.trim() || preview.isPending}
            pending={preview.isPending}
            onClick={() => preview.mutate(false)}
          >
            {t("kn.skills.runExample")}
          </Button>
          {preview.data && !preview.data.baseline && (
            <Button
              variant="ghost"
              disabled={preview.isPending}
              onClick={() => preview.mutate(true)}
            >
              {t("kn.skills.compareSample")}
            </Button>
          )}
        </div>
      </Section>
      {preview.data && (
        <Section label={t("kn.skills.sampleResult")}>
          <FilePreview name="" mimeType="text/markdown" text={preview.data.result} />
        </Section>
      )}
      {preview.data?.baseline && (
        <Section label={t("kn.skills.withoutSkill")}>
          <FilePreview name="" mimeType="text/markdown" text={preview.data.baseline.result} />
        </Section>
      )}
    </RecordSheet>
  );
}
