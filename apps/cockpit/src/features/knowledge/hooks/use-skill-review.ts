import type { components } from "@cli-core/engine-api/openapi";
import { useMutation, useQuery } from "@tanstack/react-query";
import { apiCall } from "@/api/call";
import { reportFailure } from "@/lib/action-failure";
import { useI18n } from "@/lib/i18n-context";

type Skill = components["schemas"]["Skill"];
export function useSkillReview(skill: Skill, example: string, onPublished: (skill: Skill) => void) {
  const { t } = useI18n();
  const review = useQuery({
    queryKey: ["skill-review", skill.id, skill.version],
    enabled: skill.status === "draft",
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
    },
    onError: (e) => reportFailure(t("common.actionFailed"), e),
  });

  return { review, preview, publish };
}
