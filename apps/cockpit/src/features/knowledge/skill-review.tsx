import type { components } from "@cli-core/engine-api/openapi";
import { useState } from "react";
import { FilePreview, RecordSheet, Section } from "@/components/cockpit/patterns";
import { Button, Label, Textarea } from "@/components/cockpit/patterns/controls";
import { skillBodyChange } from "@/features/knowledge/model";
import { FocusedDiff } from "@/features/workflows";
import { useI18n } from "@/lib/i18n-context";
import { useSkillReview } from "./hooks/use-skill-review";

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
  const { review, preview, publish } = useSkillReview(skill, example, (published) => {
    onPublished(published);
    onClose();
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
        <Button
          data-testid="skill-review-retry"
          variant="outline"
          onClick={() => void review.refetch()}
        >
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
          data-testid="skill-review-example"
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
            data-testid="skill-review-preview"
            pending={preview.isPending}
            onClick={() => preview.mutate(false)}
          >
            {t("kn.skills.runExample")}
          </Button>
          {preview.data && !preview.data.baseline && (
            <Button
              data-testid="skill-review-compare"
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
