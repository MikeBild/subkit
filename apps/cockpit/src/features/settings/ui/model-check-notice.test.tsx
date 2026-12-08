import { describe, expect, test } from "bun:test";
import { AI_CONNECTION_CHECK_CODES } from "@shared/ai-setup.ts";
import { ApiError } from "@/api/client";
import { translate } from "@/lib/i18n";
import { MODEL_CHECK_SENTENCE, modelCheckFailure, modelCheckFailureOf } from "../model/model-check";
import { render } from "../model/settings-fixtures";
import { ModelSaveState } from "./ai-page";
import { ModelCheckNotice } from "./model-check-notice";

const plain = (html: string) =>
  html
    .replace(/<[^>]+>/g, " ")
    .replaceAll("&quot;", '"')
    .replaceAll("&#x27;", "'")
    .replace(/\s+/g, " ")
    .trim();

function checkError(code: string, details: Record<string, unknown>) {
  return new ApiError(422, { code, message: "engine text", details }, null);
}

const noop = () => {};

describe("the model check reason", () => {
  test("is read from a 422 with a check code, the suggestion only when it is not the key", () => {
    expect(
      modelCheckFailure(
        checkError("ai_connection_model_not_found", {
          reason: "The model `gpt-9` does not exist",
          suggested_model: "gpt-4.1-nano",
        }),
      ),
    ).toEqual({
      code: "ai_connection_model_not_found",
      reason: "The model `gpt-9` does not exist",
      suggestedModel: "gpt-4.1-nano",
      termsUrl: null,
    });
    expect(
      modelCheckFailure(
        checkError("ai_connection_key_rejected", { reason: "x", suggested_model: "other" }),
      )?.suggestedModel,
    ).toBeNull();
    expect(modelCheckFailure(checkError("ai_connection_url_refused", {}))).toBeNull();
    expect(modelCheckFailure(new Error("network"))).toBeNull();
  });

  test("keeps only an https terms link", () => {
    const base = { code: "ai_connection_quota_exhausted", suggested_model: "m:free" };
    expect(
      modelCheckFailureOf({ ...base, suggested_model_terms_url: "https://openrouter.ai/terms" })
        ?.termsUrl,
    ).toBe("https://openrouter.ai/terms");
    expect(
      modelCheckFailureOf({ ...base, suggested_model_terms_url: "javascript:alert(1)" })?.termsUrl,
    ).toBeNull();
  });

  test("every code has its own sentence in German and English, in du and without exclamation marks", () => {
    const sentences = new Set<string>();
    for (const code of AI_CONNECTION_CHECK_CODES) {
      const de = translate("de", MODEL_CHECK_SENTENCE[code]);
      const en = translate("en", MODEL_CHECK_SENTENCE[code]);
      expect(de).not.toBe(MODEL_CHECK_SENTENCE[code]);
      expect(en).not.toBe(MODEL_CHECK_SENTENCE[code]);
      expect(`${de}${en}`).not.toContain("!");
      expect(de).not.toMatch(/\b(Sie|Ihr|Ihnen)\b/);
      expect(de.split(/\s+/).length).toBeLessThanOrEqual(30);
      sentences.add(de);
    }
    expect(sentences.size).toBe(AI_CONNECTION_CHECK_CODES.length);
    expect(translate("en", MODEL_CHECK_SENTENCE.ai_connection_quota_exhausted)).toContain(
      "no credit or quota left",
    );
    expect(translate("de", MODEL_CHECK_SENTENCE.ai_connection_quota_exhausted)).not.toContain(
      "abgelehnt",
    );
  });
});

describe("the model check notice", () => {
  test("names the reason and offers the switch next to continue anyway", () => {
    const failure = modelCheckFailureOf({
      code: "ai_connection_model_not_found",
      reason: "The model `gpt-9` does not exist",
      suggested_model: "gpt-4.1-nano",
    });
    if (!failure) throw new Error("expected a failure");
    if (!failure.reason || !failure.suggestedModel) throw new Error("expected model details");
    const de = plain(
      render(<ModelCheckNotice failure={failure} onSwitch={noop} onContinue={noop} />, "de"),
    );
    expect(de).toContain("gpt-9");
    expect(de).toContain(failure.reason);
    expect(de).toContain(failure.suggestedModel);
    const en = plain(
      render(<ModelCheckNotice failure={failure} onSwitch={noop} onContinue={noop} />, "en"),
    );
    expect(en).toContain("Switch to gpt-4.1-nano");
    expect(en).toContain("Continue anyway");
    expect(en).toContain("The provider says: “The model `gpt-9` does not exist”");
  });

  test("without a suggestion there is no switch, only continue anyway", () => {
    const failure = modelCheckFailureOf({
      code: "ai_connection_quota_exhausted",
      reason: "You exceeded your current quota",
    });
    if (!failure) throw new Error("expected a failure");
    const html = render(<ModelCheckNotice failure={failure} onSwitch={noop} onContinue={noop} />);
    expect(html).not.toContain("model-check-switch");
    expect(html).toContain("model-check-continue");
    expect(plain(html)).not.toContain("rejected");
  });

  test("a free variant links to its terms", () => {
    const failure = modelCheckFailureOf({
      code: "ai_connection_quota_exhausted",
      reason: "Insufficient credits",
      suggested_model: "meta-llama/llama-3.3-70b:free",
      suggested_model_terms_url: "https://openrouter.ai/terms",
    });
    if (!failure) throw new Error("expected a failure");
    const html = render(<ModelCheckNotice failure={failure} onSwitch={noop} />, "en");
    expect(html).toContain('href="https://openrouter.ai/terms"');
    expect(plain(html)).toContain("Different data-use terms apply to");
  });

  test("the model section shows the notice, a pending check and a plain save", () => {
    const failure = modelCheckFailureOf({ code: "ai_connection_timeout", reason: "No answer" });
    const props = { busy: false, onSwitch: noop, onContinue: noop };
    expect(
      plain(
        render(
          <ModelSaveState failure={failure} failed pending={false} saved={false} {...props} />,
        ),
      ),
    ).toContain("20");
    expect(
      plain(
        render(<ModelSaveState failure={null} failed={false} pending saved {...props} />, "de"),
      ),
    ).not.toBe("");
    expect(
      plain(
        render(
          <ModelSaveState failure={null} failed={false} pending={false} saved {...props} />,
          "en",
        ),
      ),
    ).toBe("Saved.");
  });
});
