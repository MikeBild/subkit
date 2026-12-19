export interface FocusedField {
  readonly secret: boolean;
  readonly place: string;
  readonly length: number;
}

export const SECRET_FIELD_FUNCTION = `const secretField = (el) => {
    if (el.type === "password") return true;
    const hints = [el.autocomplete, el.name, el.id].join(" ").replace(/([a-z])([A-Z])/g, "$1 $2");
    return /password|passwd|passwort|passcode|passphrase|kennwort|geheimzahl|one-time-code|verification.?code|seed.?phrase|api.?(?:token|key)|mnemonic|recovery|security.?answer|(?:^|[^a-z])(?:pass|secret|otp|totp|mfa|tan|pin|pwd|cvc|cvv|cc-[a-z-]+)(?:$|[^a-z])/i.test(hints);
  };`;

export const FOCUSED_FIELD_SCRIPT = `JSON.stringify((() => {
  ${SECRET_FIELD_FUNCTION}
  const place = [];
  let root = document;
  let el = root.activeElement;
  for (let depth = 0; el && depth < 8; depth += 1) {
    place.push([...root.querySelectorAll("*")].indexOf(el));
    let inner = el.shadowRoot;
    if (!inner && (el.tagName === "IFRAME" || el.tagName === "FRAME")) {
      try { inner = el.contentDocument; } catch (error) { inner = null; }
    }
    if (!inner || !inner.activeElement) break;
    root = inner;
    el = inner.activeElement;
  }
  if (!el) return null;
  const field = el.tagName === "INPUT" || el.tagName === "TEXTAREA";
  if (!field && !el.isContentEditable) return null;
  return {
    secret: field && secretField(el),
    place: place.join("."),
    length: field ? [...String(el.value)].length : -1,
  };
})())`;

export function focusedField(answer: string | null): FocusedField | null {
  try {
    const { secret, place, length } = Object(JSON.parse(String(answer))) as Record<string, unknown>;
    return typeof secret === "boolean" && typeof place === "string" && typeof length === "number"
      ? { secret, place, length }
      : null;
  } catch {
    return null;
  }
}
