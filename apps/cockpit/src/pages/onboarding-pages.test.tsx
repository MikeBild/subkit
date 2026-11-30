import { describe, expect, test } from "bun:test";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactElement } from "react";
import { StandalonePage } from "@/components/cockpit/patterns";
import { render } from "@/components/cockpit/patterns/test-utils";
import { InviteName, InviteOpen, InviteRefused } from "./invite";
import { WelcomeForm } from "./welcome";

const count = (html: string, pattern: RegExp) => html.match(pattern)?.length ?? 0;
const filled = (html: string) => count(html, /<button[^>]*data-variant="default"/g);

function withQueries(element: ReactElement, locale: "de" | "en" = "de"): string {
  return render(
    <QueryClientProvider client={new QueryClient()}>{element}</QueryClientProvider>,
    locale,
  );
}

const pending = {
  email: "mira.kessler@example.com",
  suggested_display_name: null,
  suggested_workspace_name: null,
  csrf_token: "csrf",
  expires_at: "2026-11-17T12:30:00.000Z",
};

describe("the standalone frame", () => {
  test("has one h1, the wordmark, language, theme and the bug report, and no shell", () => {
    const html = render(
      <StandalonePage title="Willkommen bei SubKit" lead="Drei Angaben." testId="page">
        <span data-x="body" />
      </StandalonePage>,
    );
    expect(count(html, /<h1[\s>]/g)).toBe(1);
    expect(html).toContain(">SubKit<");
    expect(html).toContain('data-testid="standalone-language"');
    expect(html).toContain('data-testid="standalone-theme"');
    expect(html).toContain('data-testid="feedback-open"');
    expect(html).toContain("max-w-[480px]");
    expect(html).not.toContain('data-testid="cockpit-sidebar"');
  });
});

describe("welcome", () => {
  const html = withQueries(
    <StandalonePage
      title="Willkommen bei SubKit"
      lead="Ein paar Angaben, dann kannst du loslegen."
      testId="welcome-page"
    >
      <WelcomeForm pending={pending} onExpired={() => {}} onStale={() => {}} />
    </StandalonePage>,
  );

  test("asks for three details with their help, prefilled from the sign-in", () => {
    expect(html).toContain("Dein Name");
    expect(html).toContain('value="Mira Kessler"');
    expect(html).toContain("So erscheinst du für andere in deinem Arbeitsbereich.");
    expect(html).toContain("Name deines Arbeitsbereichs");
    expect(html).toContain('value="Arbeitsbereich von Mira"');
    expect(html).toContain("Zum Beispiel deine Firma oder dein Team. Du kannst ihn später ändern.");
    expect(html).toContain("Zeitzone");
    expect(html).toContain("Aus deinem Browser erkannt. Geplante Abläufe richten sich danach.");
  });

  test("shows the signed-in identity and only the providers available to that workspace", () => {
    expect(html).toContain("Angemeldet als mira.kessler@example.com");
    expect(html).toContain('data-testid="welcome-sign-out"');
    expect(count(html, /<h1[\s>]/g)).toBe(1);
    expect(html.indexOf(">Über dich<")).toBeLessThan(html.indexOf(">KI-Zugang wählen<"));
    expect(count(html, /data-provider-id=/g)).toBe(4);
    for (const provider of ["anthropic", "openai", "gemini", "other-openai"])
      expect(html).toContain(`data-provider-id="${provider}"`);
    expect(html).toContain(">Eigener Modellserver oder Gateway<");
    expect(html).toContain(">Weitere Anbieter<");
    expect(html).not.toMatch(/type="password"/);
  });

  test("keeps the key out of every browser store", async () => {
    const source = await Bun.file(new URL("./welcome.tsx", import.meta.url)).text();
    expect(source).not.toMatch(/localStorage|sessionStorage|indexedDB|document\.cookie/);
  });

  test("shows no technical words to the person", () => {
    const text = html.replace(/<[^>]+>/g, " ");
    expect(text).not.toMatch(/\b(tenant|slug|OIDC|token|scope)\b/i);
  });

  test("reads in English with the same structure", () => {
    const en = withQueries(
      <WelcomeForm pending={pending} onExpired={() => {}} onStale={() => {}} />,
      "en",
    );
    expect(en).toContain("Your name");
    expect(en).toContain('value="Mira’s workspace"');
    expect(en).toContain(">About you<");
    expect(en).toContain(">Choose AI access<");
    expect(count(en, /data-provider-id=/g)).toBe(4);
  });
});

describe("an open invitation", () => {
  const preview = {
    workspace_name: "Albrecht & Partner",
    invited_by_name: "Jonas Albrecht",
    email_hint: "m•••@example.com",
    expires_at: "2026-11-24T13:00:00.000Z",
    providers: [{ id: "workforce", label: "Workforce" }],
  };

  test("says who invited into which workspace and offers one filled action", () => {
    const html = withQueries(<InviteOpen preview={preview} token="skinv_0123456789abcdef" />);
    expect(count(html, /<h1[\s>]/g)).toBe(1);
    expect(html).toContain("Du bist eingeladen");
    expect(html).toContain(
      "Jonas Albrecht hat dich in den Arbeitsbereich „Albrecht &amp; Partner“ eingeladen.",
    );
    expect(html).toContain("Einladung für m•••@example.com · gültig bis 24.11.2026");
    expect(filled(html)).toBe(1);
    expect(html).toContain(">Anmelden und beitreten<");
  });

  test("offers a plain button and keeps the token out of the markup, so no form posts across origins", () => {
    const html = withQueries(<InviteOpen preview={preview} token="skinv_0123456789abcdef" />);
    expect(html).not.toContain("<form");
    expect(html).not.toContain("skinv_0123456789abcdef");
    const button = html.match(/<button[^>]*data-testid="invite-provider-0"[^>]*>/)?.[0] ?? "";
    expect(button).toContain('type="button"');
  });

  test("without an inviter name the sentence stays whole", () => {
    const html = withQueries(
      <InviteOpen preview={{ ...preview, invited_by_name: null }} token="skinv_0123456789abcdef" />,
    );
    expect(html).toContain("Du wurdest in den Arbeitsbereich „Albrecht &amp; Partner“ eingeladen.");
  });

  test("several sign-in providers are named, only the first is filled", () => {
    const html = withQueries(
      <InviteOpen
        preview={{
          ...preview,
          providers: [
            { id: "workforce", label: "Workforce" },
            { id: "google", label: "Google" },
          ],
        }}
        token="skinv_0123456789abcdef"
      />,
    );
    expect(html).toContain(">Mit Konto anmelden (1)<");
    expect(html).toContain(">Mit Konto anmelden (2)<");
    expect(filled(html)).toBe(1);
    expect(
      count(html, /<button[^>]*data-variant="outline"[^>]*data-testid="invite-provider-1"/g),
    ).toBe(1);
  });
});

describe("the last step after joining", () => {
  test("asks for the name once, prefilled from the address, with one filled button", () => {
    const html = withQueries(<InviteName email="mira.kessler@example.com" />);
    expect(count(html, /<h1[\s>]/g)).toBe(1);
    expect(html).toContain("Fast geschafft");
    expect(html).toContain('value="Mira Kessler"');
    expect(html).toContain(">Beitreten<");
    expect(filled(html)).toBe(1);
  });
});

describe("a refused invitation", () => {
  const noop = () => {};
  const refused = (
    view: Parameters<typeof InviteRefused>[0]["view"],
    session: "signed-in" | "signed-out" | "unknown",
    locale: "de" | "en" = "de",
  ) =>
    render(
      <InviteRefused view={view} session={session} onOtherAddress={noop} onRetry={noop} />,
      locale,
    );

  test("signed out, it names what happened and offers sign-in as the only action", () => {
    const html = refused({ kind: "invalid" }, "signed-out");
    expect(html).toContain("Dieser Einladungslink ist nicht gültig");
    expect(html).toContain('data-testid="invite-sign-in"');
    expect(html).toContain(">Zur Anmeldung<");
    expect(html).not.toContain('data-testid="invite-back"');
  });

  test("signed in, it leads back to SubKit and never to sign-in", () => {
    const html = refused({ kind: "expired" }, "signed-in", "en");
    expect(html).toContain("This invitation has expired");
    expect(html).toContain("Ask the person who invited you for a new invitation link.");
    expect(html).toContain(">Back to SubKit<");
    expect(html).not.toContain('data-testid="invite-sign-in"');
  });

  test("while the session is unknown the footer keeps its height without actions", () => {
    const html = refused({ kind: "expired" }, "unknown");
    const row = html.slice(html.indexOf('data-slot="standalone-actions"'));
    expect(html).toContain('class="flex min-h-10 flex-wrap items-center gap-2 border-t pt-6"');
    expect(row).not.toContain("<button");
    expect(row).not.toContain("<a ");
  });

  test("the wrong address offers another sign-in, a failed check offers a retry", () => {
    const wrong = refused({ kind: "mismatch", retry: true }, "signed-out");
    expect(wrong).toContain('data-testid="invite-mismatch-retry"');
    expect(wrong).not.toContain('data-testid="invite-sign-in"');
    const later = refused({ kind: "unreachable" }, "signed-in");
    expect(later).toContain('data-testid="invite-retry"');
    expect(later).toContain('data-testid="invite-back"');
  });
});
