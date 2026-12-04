import type { SignInMethodKind, SignInPurpose } from "../routes/identity/sign-in-options.ts";
import type { AuthLocale } from "../routes/oauth/ui.ts";

interface SignInCopy {
  method: Record<SignInMethodKind, string>;
  namedAccount: (name: string) => string;
  intro: {
    default: string;
    mcpClient: (name: string) => string;
    unnamedClient: string;
    desktop: string;
    installation: string;
  };
  chooseOne: string;
  continueWithOne: string;
  refusedTitle: string;
  refusedLine: string;
  passwordLine: string;
  passkeyLine: string;
  passkeyTitle: string;
  passkeyFailed: string;
  workspace: string;
  email: string;
  password: string;
  submit: string;
  back: string;
}

export const SIGN_IN_COPY: Record<AuthLocale, SignInCopy> = {
  en: {
    method: {
      oidc: "Sign in with an account",
      password: "Sign in with email and password",
      passkey: "Sign in with a passkey",
      api_key: "Sign in with API key",
    },
    namedAccount: (name) => `Sign in with ${name}`,
    intro: {
      default: "You are signed out.",
      mcpClient: (name) => `${name} is requesting access to SubKit.`,
      unnamedClient: "An app is requesting access to SubKit.",
      desktop: "SubKit Desktop wants to connect to your account.",
      installation: "Your session in this installed app has ended.",
    },
    chooseOne: "Choose how to sign in to SubKit.",
    continueWithOne: "Sign in to continue.",
    refusedTitle: "Sign in with your account",
    refusedLine:
      "This SubKit does not offer sign-in with email and password or a passkey. Sign in with your account.",
    passwordLine: "Use the email and password of your SubKit account, or a passkey.",
    passkeyLine: "Use a passkey you added to your SubKit profile.",
    passkeyTitle: "Sign in with a passkey",
    passkeyFailed: "The passkey could not be verified.",
    workspace: "Workspace",
    email: "Email",
    password: "Password",
    submit: "Sign in",
    back: "Back",
  },
  de: {
    method: {
      oidc: "Mit Konto anmelden",
      password: "Mit E-Mail und Passwort anmelden",
      passkey: "Mit Passkey anmelden",
      api_key: "Mit API-Schlüssel anmelden",
    },
    namedAccount: (name) => `Mit ${name} anmelden`,
    intro: {
      default: "Du bist abgemeldet.",
      mcpClient: (name) => `${name} möchte auf SubKit zugreifen.`,
      unnamedClient: "Eine App möchte auf SubKit zugreifen.",
      desktop: "SubKit Desktop möchte sich mit deinem Konto verbinden.",
      installation: "Deine Sitzung in dieser installierten App ist abgelaufen.",
    },
    chooseOne: "Wähle, wie du dich bei SubKit anmeldest.",
    continueWithOne: "Melde dich an, um fortzufahren.",
    refusedTitle: "Mit deinem Konto anmelden",
    refusedLine:
      "Dieses SubKit bietet keine Anmeldung mit E-Mail und Passwort oder Passkey an. Melde dich mit deinem Konto an.",
    passwordLine: "Nutze E-Mail und Passwort deines SubKit-Kontos oder einen Passkey.",
    passkeyLine: "Nutze einen Passkey, den du in deinem SubKit-Profil hinzugefügt hast.",
    passkeyTitle: "Mit Passkey anmelden",
    passkeyFailed: "Der Passkey konnte nicht bestätigt werden.",
    workspace: "Arbeitsbereich",
    email: "E-Mail",
    password: "Passwort",
    submit: "Anmelden",
    back: "Zurück",
  },
};

export function signInMethodLabel(
  locale: AuthLocale,
  kind: SignInMethodKind,
  displayName: string | null,
): string {
  const copy = SIGN_IN_COPY[locale];
  return kind === "oidc" && displayName ? copy.namedAccount(displayName) : copy.method[kind];
}

export function signInLine(locale: AuthLocale, purpose: SignInPurpose, several: boolean): string {
  const copy = SIGN_IN_COPY[locale];
  const intro =
    purpose.kind === "mcp_client"
      ? purpose.clientName
        ? copy.intro.mcpClient(purpose.clientName)
        : copy.intro.unnamedClient
      : copy.intro[purpose.kind];
  return `${intro} ${several ? copy.chooseOne : copy.continueWithOne}`;
}
