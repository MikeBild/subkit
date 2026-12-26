import { holdsHiddenValue } from "../device/hidden-value.ts";
import { CLOSE_ACCOUNT_WORDS_DE, EXPOSURE_WORDS_DE } from "../i18n/click-words.ts";
import { CONSENT_FILLER_WORDS } from "../i18n/consent-words.ts";

export type BrowserActionClass = "read" | "prepare" | "commit";

export type BrowserActionKind =
  | "open"
  | "wait"
  | "extract"
  | "snapshot"
  | "screenshot"
  | "pdf"
  | "download"
  | "fill"
  | "select"
  | "check"
  | "key"
  | "click"
  | "submit";

export interface BrowserActionTarget {
  readonly action: BrowserActionKind;
  readonly page_url: string;
  readonly role?: string | null;
  readonly name?: string | null;
  readonly input_type?: string | null;
  readonly href?: string | null;
  readonly download?: boolean;
  readonly expands?: boolean;
  readonly in_form?: boolean;
  readonly form_action?: string | null;
  readonly form_method?: string | null;
  readonly form_role?: string | null;
  readonly container?: string | null;
  readonly key?: string | null;
}

export interface CredentialFieldHint {
  readonly input_type?: string | null | undefined;
  readonly autocomplete?: string | null | undefined;
}

export const READ_ACTIONS: ReadonlySet<BrowserActionKind> = new Set<BrowserActionKind>([
  "open",
  "wait",
  "extract",
  "snapshot",
  "screenshot",
  "pdf",
]);

function words(terms: readonly string[]): RegExp {
  return new RegExp(`(?:^|[^\\p{L}\\p{N}])(?:${terms.join("|")})`, "u");
}

export const COMMIT_TERMS_LIST: readonly string[] = [
  "send",
  "submit",
  "place order",
  "order",
  "buy",
  "purchase",
  "pay",
  "checkout and pay",
  "book",
  "reserve",
  "confirm",
  "accept",
  "agree",
  "i agree",
  "delete",
  "remove",
  "erase",
  "destroy",
  "discard",
  "cancel (?:my |the |your )?(?:order|subscription|booking|reservation|membership|account|plan|contract|payment)",
  "unsubscribe",
  "upload",
  "save",
  "publish",
  "post",
  "sign up",
  "signup",
  "sign out",
  "log out",
  "logout",
  "transfer",
  "donate",
  "subscribe",
  "register",
  "reply",
  "forward",
  "share",
  "invite",
  "approve",
  "reject",
  "decline",
  "archive",
  "block",
  "report",
  "follow",
  "update",
  "change password",
  "reset",
  "senden",
  "absenden",
  "abschicken",
  "verschicken",
  "versenden",
  "einreichen",
  "bestell",
  "zahlungspflichtig",
  "kaufen",
  "jetzt kaufen",
  "bezahl",
  "zahlen",
  "buchen",
  "reservier",
  "bestätig",
  "akzeptier",
  "zustimm",
  "annehmen",
  "einverstanden",
  "lösch",
  "entfern",
  "verwerfen",
  "kündig",
  "stornier",
  "hochlad",
  "speicher",
  "veröffentlich",
  "posten",
  "unterschreib",
  "unterzeichn",
  "überweis",
  "spende",
  "abonnier",
  "registrier",
  "abmeld",
  "antwort",
  "weiterleit",
  "teilen",
  "einlad",
  "genehmig",
  "freigeb",
  "ablehn",
  "archivier",
  "blockier",
  "melden",
  "folgen",
  "aktualisier",
  "übernehmen",
  "zurücksetzen",
  "move (?:[\\p{L}\\p{N}]+ ){0,3}to (?:the )?(?:trash|bin)(?!\\p{L})",
  "in den papierkorb",
  "leave(?!\\p{L})",
  "verlassen",
  "austreten",
  "go live(?!\\p{L})",
  "live schalten",
  "close (?:my |the |your |this )?account",
  ...CLOSE_ACCOUNT_WORDS_DE,
];
const COMMIT_TERMS = words(COMMIT_TERMS_LIST);

export const EXPOSURE_TERMS_LIST: readonly string[] = [
  "public(?!\\p{L})",
  "anyone (?:with|on|can)(?!\\p{L})",
  "everyone(?!\\p{L})",
  ...EXPOSURE_WORDS_DE,
];
const EXPOSURE_TERMS = words(EXPOSURE_TERMS_LIST);

export const DESTRUCTIVE_TERMS_LIST: readonly string[] = [
  "delete",
  "remove",
  "pay",
  "buy",
  "order",
  "unsubscribe",
  "lösch",
  "entfern",
  "bezahl",
  "kaufen",
  "bestell",
  "kündig",
  "abmeld",
  "logout",
  "log out",
  "sign out",
];
const DESTRUCTIVE_TERMS = words(DESTRUCTIVE_TERMS_LIST);

export const CONSENT_TERMS_LIST: readonly string[] = [
  "cookie",
  "cookies",
  "consent",
  "einwillig",
  "tracking settings",
  "tracking preferences",
  "tracking-einstellung",
  "datenschutzeinstellung",
  "privatsphäre-einstellung",
  "privacy settings",
  "privacy preferences",
];
const CONSENT_TERMS = words(CONSENT_TERMS_LIST);
const CONSENT_TERM_WORDS = new RegExp(
  `(?<![\\p{L}\\p{N}])(?:${CONSENT_TERMS_LIST.join("|")})(?:s|en|ung|ungen|einstellung|einstellungen)?(?!\\p{L})`,
  "gu",
);

export const CONSENT_CHOICES_LIST: readonly string[] = [
  "accept",
  "agree",
  "allow",
  "reject",
  "refuse",
  "decline",
  "deny",
  "necessary",
  "essential",
  "save",
  "selection",
  "preferences",
  "settings",
  "customize",
  "manage",
  "continue without",
  "got it",
  "ok",
  "akzeptier",
  "zustimm",
  "einverstanden",
  "erlauben",
  "ablehn",
  "notwendig",
  "erforderlich",
  "auswahl",
  "speicher",
  "einstellung",
  "anpassen",
  "verstanden",
];
const CONSENT_CHOICES = words(CONSENT_CHOICES_LIST);
const CONSENT_CHOICE_WORDS = new RegExp(
  `(?<![\\p{L}\\p{N}])(?:${CONSENT_CHOICES_LIST.join("|")})\\p{L}*`,
  "gu",
);

export const CONSENT_REFUSALS_LIST: readonly string[] = [
  "reject",
  "refuse",
  "decline",
  "deny",
  "necessary only",
  "only necessary",
  "essential only",
  "only essential",
  "continue without",
  "ablehn",
  "nur notwendig",
  "nur erforderlich",
];
const CONSENT_REFUSALS = words(CONSENT_REFUSALS_LIST);

export const TERMS_TERMS_LIST: readonly string[] = [
  "terms",
  "conditions",
  "agb",
  "geschäftsbedingung",
  "nutzungsbedingung",
  "bedingungen",
  "vertrag",
  "contract",
  "widerruf",
];
const TERMS_TERMS = words(TERMS_TERMS_LIST);

export const CONSENT_SPOILERS_LIST: readonly string[] = [
  ...TERMS_TERMS_LIST,
  "pay",
  "payment",
  "charged",
  "your order",
  "place order",
  "subscribe",
  "subscription",
  "membership",
  "trial",
  "bezahl",
  "zahlung",
  "zahlungspflichtig",
  "kostenpflichtig",
  "bestell",
  "abonn",
  "abo",
  "mitgliedschaft",
  "probemonat",
];
const CONSENT_SPOILERS = words(CONSENT_SPOILERS_LIST);
const PRICE = /(?:[€$£]|\b(?:eur|usd|gbp|chf)\b)\s*\d|\d\s*(?:[€$£]|(?:eur|usd|gbp|chf|euro)\b)/u;

export const SEARCH_NAMES_LIST: readonly string[] = ["search", "suche", "suchen", "find", "finden"];
const SEARCH_NAMES = words(SEARCH_NAMES_LIST);

export const PREPARE_NAMES_LIST: readonly string[] = [
  "add to cart",
  "add to basket",
  "in den warenkorb",
  "zum warenkorb",
  "warenkorb",
  "einkaufswagen",
  "add to bag",
  "weiter einkaufen",
  "continue shopping",
  "merken",
  "wishlist",
  "merkliste",
  "compare",
  "vergleich",
  "filter",
  "sort",
  "sortier",
  "show",
  "anzeigen",
  "load more",
  "expand",
  "collapse",
  "ausklappen",
  "einklappen",
  "details",
  "menu",
  "menü",
  "zoom",
  "sign in",
  "log in",
  "login",
  "anmelden",
  "einloggen",
  "help",
  "hilfe",
  "copy",
  "kopieren",
];
const PREPARE_NAMES = words(PREPARE_NAMES_LIST);

export const WHOLE_PREPARE_NAMES_LIST: readonly string[] = [
  "go",
  "los",
  "next",
  "weiter",
  "previous",
  "zurück",
  "back",
  "vorherige",
  "nächste",
  "close",
  "schließen",
  "dismiss",
  "cancel",
  "abbrechen",
  "open",
  "öffnen",
  "more",
  "mehr",
  "less",
  "weniger",
  "select",
  "auswählen",
];
const HARMLESS_OBJECTS_LIST: readonly string[] = [
  "dialog",
  "window",
  "popup",
  "panel",
  "sidebar",
  "tab",
  "banner",
  "page",
  "step",
  "slide",
  "image",
  "month",
  "week",
  "day",
  "results",
  "options",
  "fenster",
  "seitenleiste",
  "leiste",
  "hinweis",
  "seite",
  "schritt",
  "bild",
  "monat",
  "woche",
  "tag",
  "ergebnisse",
  "optionen",
];
const WHOLE_PREPARE_NAMES = new RegExp(
  `^(?:(?:the|this|den|das|die|dieses|diesen|diese) )?(?:(?:${HARMLESS_OBJECTS_LIST.join("|")}) )?(?:${WHOLE_PREPARE_NAMES_LIST.join("|")})(?: (?:(?:the|this) )?(?:${HARMLESS_OBJECTS_LIST.join("|")}))?[\\s.…›»→>]*$`,
  "u",
);

export const PREPARE_ROLES: ReadonlySet<string> = new Set([
  "tab",
  "option",
  "combobox",
  "treeitem",
  "radio",
  "checkbox",
  "searchbox",
  "textbox",
  "slider",
  "spinbutton",
  "listbox",
  "scrollbar",
]);

export const COMMIT_PATH_SEGMENTS: readonly string[] = [
  "logout",
  "log-out",
  "signout",
  "sign-out",
  "delete",
  "remove",
  "unsubscribe",
  "cancel",
  "checkout",
  "pay",
  "payment",
  "order",
  "purchase",
  "confirm",
  "accept",
  "approve",
  "activate",
  "abmelden",
  "loeschen",
  "löschen",
  "kuendigen",
  "kündigen",
];

const COMMIT_PATH = new RegExp(
  `(?:^|[/_\\-.?=&])(?:${COMMIT_PATH_SEGMENTS.join("|")})(?:$|[/_\\-.?=&#])`,
);

export const PREPARE_KEYS: ReadonlySet<string> = new Set([
  "tab",
  "shift+tab",
  "escape",
  "esc",
  "arrowup",
  "arrowdown",
  "arrowleft",
  "arrowright",
  "up",
  "down",
  "left",
  "right",
  "home",
  "end",
  "pageup",
  "pagedown",
]);

function text(value: string | null | undefined): string {
  return (value ?? "").normalize("NFC").toLowerCase().replace(/\s+/g, " ").trim();
}

function isGetMethod(method: string | null | undefined): boolean {
  const value = text(method);
  return value === "" || value === "get";
}

export function hasCommitPath(url: string): boolean {
  return COMMIT_PATH.test(url.toLowerCase());
}

function runsScript(href: string): boolean {
  return /#!?$/u.test(href);
}

function classifyLink(target: BrowserActionTarget, name: string): BrowserActionClass {
  const href = (target.href ?? "").trim();
  if (href === "" || /^javascript:/i.test(href)) return "commit";
  if (DESTRUCTIVE_TERMS.test(name) || hasCommitPath(href)) return "commit";
  if (!/^(https?:|\/|#|\.|\?)/i.test(href) && /^[a-z][a-z0-9+.-]*:/i.test(href)) return "commit";
  return target.download ? "prepare" : "read";
}

function classifyFormSubmit(target: BrowserActionTarget): BrowserActionClass {
  if (!isGetMethod(target.form_method)) return "commit";
  const action = target.form_action;
  return typeof action === "string" && hasCommitPath(action) ? "commit" : "prepare";
}

function isSearchContext(target: BrowserActionTarget, role: string): boolean {
  return (
    text(target.form_role) === "search" ||
    text(target.input_type) === "search" ||
    role === "searchbox"
  );
}

function classifyCheck(
  target: BrowserActionTarget,
  name: string,
  role: string,
): BrowserActionClass {
  if (TERMS_TERMS.test(name) || EXPOSURE_TERMS.test(name)) return "commit";
  const container = holdsHiddenValue(target.container) ? "" : text(target.container);
  if (CONSENT_TERMS.test(`${name} ${container}`)) return "prepare";
  return role === "switch" ? "commit" : "prepare";
}

function submitsForm(target: BrowserActionTarget, role: string): boolean {
  if (target.action === "submit") return true;
  return target.in_form === true && role === "button" && text(target.input_type) !== "button";
}

function staysOnPage(href: string | null | undefined): boolean {
  const value = (href ?? "").trim();
  if (value === "") return true;
  return /^(?:https?:|\/|#|\.|\?)/i.test(value) && value.includes("#") && !hasCommitPath(value);
}

function isUnclear(target: BrowserActionTarget): boolean {
  return holdsHiddenValue(target.name) || holdsHiddenValue(target.href);
}

function onlyConsentWords(name: string): boolean {
  return name
    .replace(CONSENT_TERM_WORDS, " ")
    .replace(CONSENT_CHOICE_WORDS, " ")
    .split(/[^\p{L}\p{N}]+/u)
    .every((word) => word === "" || CONSENT_FILLER_WORDS.has(word));
}

function isConsentChoice(target: BrowserActionTarget, name: string): boolean {
  if (DESTRUCTIVE_TERMS.test(name) || TERMS_TERMS.test(name) || PRICE.test(name)) return false;
  if (alwaysAskClassForName(name) !== null || !staysOnPage(target.href)) return false;
  if (!onlyConsentWords(name)) return false;
  if (CONSENT_SPOILERS.test(name)) return false;
  if (CONSENT_TERMS.test(name)) return true;
  const container = holdsHiddenValue(target.container) ? "" : text(target.container);
  if (!CONSENT_TERMS.test(container) || !CONSENT_CHOICES.test(name)) return false;
  if (CONSENT_REFUSALS.test(name)) return true;
  return !CONSENT_SPOILERS.test(container) && !PRICE.test(container);
}

function isHarmlessName(name: string): boolean {
  return SEARCH_NAMES.test(name) || PREPARE_NAMES.test(name) || WHOLE_PREPARE_NAMES.test(name);
}

function classifyClick(
  target: BrowserActionTarget,
  name: string,
  role: string,
): BrowserActionClass {
  if (isConsentChoice(target, name)) return "prepare";
  if (isSearchContext(target, role) && isGetMethod(target.form_method)) return "prepare";
  if (COMMIT_TERMS.test(name)) return "commit";
  const href = (target.href ?? "").trim();
  if (href !== "" ? !runsScript(href) : role === "link") return classifyLink(target, name);
  if (EXPOSURE_TERMS.test(name) || hasCommitPath(href)) return "commit";
  if (submitsForm(target, role)) return classifyFormSubmit(target);
  if (PREPARE_ROLES.has(role) || target.expands === true) return "prepare";
  return isHarmlessName(name) ? "prepare" : "commit";
}

function classifyKey(target: BrowserActionTarget, name: string, role: string): BrowserActionClass {
  const key = text(target.key);
  if (key !== "enter" && key !== "return") return PREPARE_KEYS.has(key) ? "prepare" : "commit";
  if (target.in_form !== true || isUnclear(target)) return "commit";
  if (isSearchContext(target, role) && isGetMethod(target.form_method)) return "prepare";
  if (COMMIT_TERMS.test(name)) return "commit";
  return classifyFormSubmit(target);
}

export function classifyBrowserAction(target: BrowserActionTarget): BrowserActionClass {
  if (READ_ACTIONS.has(target.action)) return "read";
  if (target.action === "download") return "prepare";
  if (target.action === "fill" || target.action === "select") return "prepare";
  const name = text(target.name);
  const role = text(target.role);
  if (target.action === "key") return classifyKey(target, name, role);
  if (isUnclear(target)) return "commit";
  if (target.action === "check") return classifyCheck(target, name, role);
  return classifyClick(target, name, role);
}

export const CREDENTIAL_AUTOCOMPLETE: ReadonlySet<string> = new Set([
  "current-password",
  "new-password",
  "one-time-code",
]);

export function isCredentialField(field: CredentialFieldHint): boolean {
  if (text(field.input_type) === "password") return true;
  return text(field.autocomplete)
    .split(" ")
    .some((token) => CREDENTIAL_AUTOCOMPLETE.has(token) || token.startsWith("cc-"));
}

export type AlwaysAskClass = "payment" | "deletion" | "sending" | "credential" | "unclear";

export const PAYMENT_TERMS_LIST: readonly string[] = [
  "pay",
  "buy",
  "purchase",
  "place order",
  "order now",
  "complete order",
  "donate",
  "transfer",
  "subscribe",
  "bezahl",
  "zahlen",
  "zahlungspflichtig",
  "kaufen",
  "jetzt kaufen",
  "bestellen",
  "jetzt bestellen",
  "bestellung absenden",
  "überweis",
  "spende",
  "abonnier",
];
const PAYMENT_TERMS = words(PAYMENT_TERMS_LIST);

export const DELETION_TERMS_LIST: readonly string[] = [
  "delete",
  "remove",
  "erase",
  "destroy",
  "discard",
  "empty trash",
  "lösch",
  "entfern",
  "verwerfen",
  "papierkorb leeren",
  "move (?:[\\p{L}\\p{N}]+ ){0,3}to (?:the )?(?:trash|bin)(?!\\p{L})",
  "in den papierkorb",
  "close (?:my |the |your |this )?account",
  ...CLOSE_ACCOUNT_WORDS_DE,
];
const DELETION_TERMS = words(DELETION_TERMS_LIST);

export const SENDING_TERMS_LIST: readonly string[] = [
  "send",
  "reply",
  "forward",
  "share",
  "invite",
  "post",
  "publish",
  "submit",
  "senden",
  "absenden",
  "abschicken",
  "verschicken",
  "versenden",
  "antwort",
  "weiterleit",
  "teilen",
  "einlad",
  "veröffentlich",
  "posten",
  "einreichen",
  "go live(?!\\p{L})",
  "live schalten",
  "anyone with(?!\\p{L})",
  "make public(?!\\p{L})",
];
const SENDING_TERMS = words(SENDING_TERMS_LIST);

export function alwaysAskClassForName(name: string | null | undefined): AlwaysAskClass | null {
  const value = text(name);
  if (PAYMENT_TERMS.test(value)) return "payment";
  if (DELETION_TERMS.test(value)) return "deletion";
  if (SENDING_TERMS.test(value)) return "sending";
  return null;
}

export function alwaysAskClass(
  target: BrowserActionTarget,
  field: CredentialFieldHint = {},
): AlwaysAskClass | null {
  const typing = target.action === "fill" || target.action === "key" || target.action === "select";
  if (typing && isCredentialField({ input_type: target.input_type, ...field })) {
    return "credential";
  }
  if (classifyBrowserAction(target) !== "commit") return null;
  const named = alwaysAskClassForName(target.name);
  return isUnclear(target) && (named === null || named === "sending") ? "unclear" : named;
}
