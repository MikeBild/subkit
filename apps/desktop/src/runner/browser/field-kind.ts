export type FieldKind = "secret" | "plain";

export const SECRET_FIELD =
  "/password|passwd|passwort|kennwort|one-time-code|(?:^|[^a-z])(?:otp|pin|pwd|cvc|cvv|cc-[a-z-]+)(?:$|[^a-z])/i";

export const FIELD_KIND_SCRIPT = `(() => {
  let el = document.activeElement;
  for (let depth = 0; el && depth < 8; depth += 1) {
    let inner = el.shadowRoot ? el.shadowRoot.activeElement : null;
    if (!inner && (el.tagName === "IFRAME" || el.tagName === "FRAME")) {
      try { inner = el.contentDocument ? el.contentDocument.activeElement : null; } catch (error) { inner = null; }
    }
    if (!inner) break;
    el = inner;
  }
  if (!el) return "unknown";
  if (el.isContentEditable) return "plain";
  if (el.tagName !== "INPUT" && el.tagName !== "TEXTAREA") return "unknown";
  const hints = [el.autocomplete, el.name, el.id].join(" ");
  return el.type === "password" || ${SECRET_FIELD}.test(hints) ? "secret" : "plain";
})()`;

export function fieldKind(answer: string | null): FieldKind | null {
  return answer === "secret" || answer === "plain" ? answer : null;
}
