import { useMutation } from "@tanstack/react-query";
import { useRef, useState } from "react";
import { type ApiResponse, apiCall } from "@/api/call";
import { absolute, conversationHref } from "@/app/links";
import type { Translate } from "@/lib/i18n";
import { useI18n } from "@/lib/i18n-context";
import type { SetupJob } from "./model/setup-model";

function sampleResult(output: unknown, locale: string, t: Translate): string {
  const euro = new Intl.NumberFormat(locale, { style: "currency", currency: "EUR" });
  if (Array.isArray(output) && output.every((item) => typeof item === "string"))
    return output.join("\n");
  const row = Array.isArray(output) && output.length === 1 ? output[0] : output;
  if (row && typeof row === "object") {
    if (typeof row.orders === "number" && typeof row.revenue_eur === "number") {
      return t("setup.sample.numbers", {
        orders: row.orders,
        revenue: euro.format(row.revenue_eur),
      });
    }
    if (Array.isArray(row.completed) && Array.isArray(row.open)) {
      return t("setup.sample.week", {
        completed: row.completed.join(", "),
        open: row.open.join(", "),
      });
    }
    if (typeof row.previous_eur === "number" && typeof row.current_eur === "number") {
      return t("setup.sample.prices", {
        previous: euro.format(row.previous_eur),
        current: euro.format(row.current_eur),
      });
    }
  }
  return JSON.stringify(output, null, 2);
}

export function useSetupSample(job: SetupJob) {
  const { t, locale } = useI18n();
  const conversation = useRef<string | null>(null);
  type SampleResponse = ApiResponse<"/v1/conversations", "post">;
  const [definition, setDefinition] = useState<SampleResponse["sample_to_save"]>();
  const save = useMutation({
    mutationFn: async () => {
      if (!definition || !conversation.current) throw new Error(t("setup.sample.saveFailed"));
      return apiCall("post", "/v1/conversations/{id}/setup-sample/final-run", {
        path: { id: conversation.current },
      });
    },
    onSuccess: () => {
      setDefinition(undefined);
      if (conversation.current)
        window.location.assign(absolute(conversationHref(conversation.current)));
    },
  });
  const preview = useMutation({
    mutationFn: async () => {
      if (!conversation.current) {
        const created = await apiCall("post", "/v1/conversations", {
          body: {
            setup_sample: job,
            title: t("setup.sample.title", { job: t(`setup.job.${job}`) }),
          },
        });
        conversation.current = created.conversation.id;
        setDefinition(created.sample_to_save);
      }
      const result = await apiCall("post", "/v1/conversations/{id}/preview", {
        path: { id: conversation.current },
        body: { environment: "dev", preview_only: true },
      });
      if (
        !result.ok ||
        !result.data ||
        typeof result.data !== "object" ||
        !("final_output" in result.data) ||
        result.data.final_output == null
      )
        throw new Error(t("setup.sample.failed"));
      const output = result.data.final_output;
      return {
        id: conversation.current,
        text: sampleResult(output, locale, t),
      };
    },
  });
  return {
    t,
    definition,
    save,
    preview,
  };
}
