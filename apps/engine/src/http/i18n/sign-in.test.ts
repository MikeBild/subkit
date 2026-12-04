import { describe, expect, test } from "bun:test";
import { planSignIn, type SignInFacts } from "../routes/identity/sign-in-options.ts";
import {
  type PageLook,
  renderLocalLogin,
  renderLocalSignInRefused,
  renderProviderChoice,
} from "../routes/oauth/ui.ts";
import { SIGN_IN_COPY } from "./sign-in.ts";

const DE: PageLook = { locale: "de", scheme: null };
const EN: PageLook = { locale: "en", scheme: null };
const ACCOUNT = { id: "acme", protocol: "oidc" as const, label: "Acme ID" };

function page(input: Partial<SignInFacts>, look: PageLook): string {
  const plan = planSignIn({
    providers: [],
    local: { password: false, passkey: false },
    hosted: false,
    purpose: { kind: "default" },
    ...input,
  });
  const choices = plan.options.map((option) => ({
    kind: option.kind,
    displayName: option.displayName,
    primary: option.primary,
    href: `/start?provider=${option.providerId}`,
  }));
  return renderProviderChoice(choices, look, undefined, plan.purpose);
}

function buttons(html: string): string[] {
  return [...html.matchAll(/<a class="button (primary|outline)"[^>]*>([^<]*)<\/a>/g)].map(
    (match) => `${match[1]}: ${match[2]}`,
  );
}

function subtitle(html: string): string {
  return html.match(/<p class="muted">([^<]*)<\/p>/)?.[1] ?? "";
}

describe("the sign-in page shows what the deployment offers", () => {
  test("hosted cloud with its account provider shows one action, never a local account", () => {
    const html = page(
      { providers: [ACCOUNT], local: { password: true, passkey: false }, hosted: true },
      DE,
    );
    expect(buttons(html)).toEqual(["primary: Mit Konto anmelden"]);
    expect(subtitle(html)).toBe("Du bist abgemeldet. Melde dich an, um fortzufahren.");
    expect(html).not.toContain("lokal");
  });

  test("self-hosted with OIDC and local accounts names both concretely", () => {
    const html = page({ providers: [ACCOUNT], local: { password: true, passkey: true } }, DE);
    expect(buttons(html)).toEqual([
      "primary: Mit Konto anmelden",
      "outline: Mit E-Mail und Passwort anmelden",
    ]);
    expect(subtitle(html)).toBe("Du bist abgemeldet. Wähle, wie du dich bei SubKit anmeldest.");
    expect(html).toContain('data-testid="auth-provider-sso"');
    expect(html).toContain('data-testid="auth-provider-local"');
  });

  test("several account providers carry their configured names", () => {
    const html = page(
      { providers: [ACCOUNT, { id: "harbor", protocol: "oidc", label: "Harbor" }] },
      EN,
    );
    expect(buttons(html)).toEqual([
      "primary: Sign in with Acme ID",
      "outline: Sign in with Harbor",
    ]);
  });

  test("hosted cloud hides passkeys even when some exist", () => {
    const html = page(
      { providers: [ACCOUNT], local: { password: true, passkey: true }, hosted: true },
      EN,
    );
    expect(buttons(html)).toEqual(["primary: Sign in with an account"]);
    expect(html).not.toContain('data-testid="auth-provider-passkey"');
  });

  test("self-hosted with passkeys only offers the passkey as the second way", () => {
    const html = page({ providers: [ACCOUNT], local: { password: false, passkey: true } }, EN);
    expect(buttons(html)).toEqual([
      "primary: Sign in with an account",
      "outline: Sign in with a passkey",
    ]);
    expect(html).toContain('data-testid="auth-provider-passkey"');
  });

  test("local accounts only show a single primary action", () => {
    const html = page({ local: { password: true, passkey: false } }, EN);
    expect(buttons(html)).toEqual(["primary: Sign in with email and password"]);
    expect(subtitle(html)).toBe("You are signed out. Sign in to continue.");
  });

  test("an app asking for access is named in the subtitle", () => {
    const html = page(
      { providers: [ACCOUNT], purpose: { kind: "mcp_client", clientName: "Claude" } },
      DE,
    );
    expect(subtitle(html)).toBe(
      "Claude möchte auf SubKit zugreifen. Melde dich an, um fortzufahren.",
    );
    const unnamed = page(
      { providers: [ACCOUNT], purpose: { kind: "mcp_client", clientName: null } },
      EN,
    );
    expect(subtitle(unnamed)).toBe("An app is requesting access to SubKit. Sign in to continue.");
  });

  test("desktop and installed apps get their own subtitle", () => {
    expect(subtitle(page({ providers: [ACCOUNT], purpose: { kind: "desktop" } }, EN))).toBe(
      "SubKit Desktop wants to connect to your account. Sign in to continue.",
    );
    const installed = page(
      {
        providers: [ACCOUNT, { id: "api-key", protocol: "api_key", label: "API key" }],
        local: { password: true, passkey: true },
        purpose: { kind: "installation" },
      },
      DE,
    );
    expect(buttons(installed)).toEqual(["primary: Mit Konto anmelden"]);
    expect(subtitle(installed)).toBe(
      "Deine Sitzung in dieser installierten App ist abgelaufen. Melde dich an, um fortzufahren.",
    );
  });

  test("the copy is free of exclamation marks and the vague local account wording", () => {
    for (const look of [DE, EN]) {
      const html = page(
        {
          providers: [ACCOUNT, { id: "api-key", protocol: "api_key", label: "API key" }],
          local: { password: true, passkey: true },
        },
        look,
      );
      expect(html).not.toMatch(/lokale[ms]? Konto|local account/);
      expect(subtitle(html)).not.toContain("!");
    }
  });
});

describe("the email and password page", () => {
  test("names the method it offers and keeps the passkey as an alternative", () => {
    const html = renderLocalLogin("s", DE);
    expect(html).toContain(">Mit E-Mail und Passwort anmelden</h1>");
    expect(html).toContain('name="password"');
    expect(html).toContain(">Mit Passkey anmelden</button>");
    expect(html).toContain('data-testid="auth-local-back"');
  });

  test("the passkey variant asks only for workspace and email", () => {
    const html = renderLocalLogin("s", EN, "passkey");
    expect(html).toContain(`>${SIGN_IN_COPY.en.passkeyTitle}</h1>`);
    expect(html).not.toContain('name="password"');
    expect(html).toContain('name="tenant_slug"');
    expect(html).toContain('name="email"');
    expect(html).toContain('class="button primary" type="button" id="passkey-login"');
  });
});

describe("a deployment without local sign-in", () => {
  test("refuses email, password and passkey and leads back to the account sign-in", () => {
    const german = renderLocalSignInRefused("/v1/identity/login/start?login_state=s", DE);
    expect(german).toContain('role="alert"');
    expect(german).toContain(">Mit deinem Konto anmelden</h1>");
    expect(german).toContain(
      "Dieses SubKit bietet keine Anmeldung mit E-Mail und Passwort oder Passkey an. Melde dich mit deinem Konto an.",
    );
    expect(buttons(german)).toEqual(["primary: Mit Konto anmelden"]);
    expect(german).toContain('href="/v1/identity/login/start?login_state=s"');
    expect(german).toContain('data-testid="auth-account-sign-in"');
    const english = renderLocalSignInRefused("/v1/identity/login/start", EN);
    expect(english).toContain(
      "This SubKit does not offer sign-in with email and password or a passkey. Sign in with your account.",
    );
    for (const locale of ["en", "de"] as const)
      expect(SIGN_IN_COPY[locale].refusedLine).not.toContain("!");
    expect(english).not.toContain('name="password"');
  });
});
