import { describe, expect, test } from "bun:test";
import { JSDOM } from "jsdom";
import { buildCredentialSetupFormHtml } from "./connectors/credentials-setup.ts";
import { renderFeedbackForm } from "./feedback-form-page.ts";
import { renderDesktopLoginConfirm } from "./identity/desktop-login-pages.ts";
import {
  type PageLook,
  renderApiKeyLogin,
  renderConsentPage,
  renderLocalLogin,
  renderProviderChoice,
  renderServerErrorPage,
} from "./oauth/ui.ts";

const NOT_TEXT = new Set([
  "hidden",
  "checkbox",
  "radio",
  "file",
  "submit",
  "button",
  "reset",
  "image",
  "range",
  "color",
]);

const AUTH_TYPES = ["signed_jwt", "bearer", "basic", "header", "query", "aws_sigv4"] as const;

const PAGES: Record<string, { render: (look: PageLook) => string; fields: number }> = {
  "password sign-in": { render: (look) => renderLocalLogin("state", look), fields: 3 },
  "passkey sign-in": { render: (look) => renderLocalLogin("state", look, "passkey"), fields: 2 },
  "api key sign-in": {
    render: (look) => renderApiKeyLogin("/v1/identity/login/start", "api-key", "s", "", look),
    fields: 1,
  },
  "provider choice": {
    render: (look) =>
      renderProviderChoice(
        [{ kind: "oidc", href: "/workforce", displayName: null, primary: true }],
        look,
      ),
    fields: 0,
  },
  consent: {
    render: (look) =>
      renderConsentPage({
        clientName: "Probe",
        tenantName: "Example",
        userEmail: "operator@example.com",
        offeredScopes: ["mcp:read", "mcp:authoring"],
        preChecked: ["mcp:read"],
        csrfToken: "csrf",
        state: "state",
        clientId: "client",
        redirectUri: "https://probe.example/callback",
        resource: "",
        look,
      }),
    fields: 0,
  },
  "server error": {
    render: (look) => renderServerErrorPage(look, "4bf92f3577b34da6a3ce929d0e0e4736"),
    fields: 0,
  },
  "feedback form": { render: (look) => renderFeedbackForm(look), fields: 2 },
  "desktop sign-in": {
    render: (look) =>
      renderDesktopLoginConfirm({
        deviceLabel: "Laptop",
        tenantName: "Example",
        userEmail: "operator@example.com",
        requestToken: "request",
        csrfToken: "csrf",
        look,
      }),
    fields: 0,
  },
  ...Object.fromEntries(
    AUTH_TYPES.map((authType) => [
      `connector sign-in ${authType}`,
      {
        render: (look: PageLook) =>
          buildCredentialSetupFormHtml({
            action: "/v1/connectors/credentials-setup",
            label: "Probe",
            auth_type: authType,
            grant: "grant",
            mode: "connect",
            look,
          }),
        fields:
          authType === "signed_jwt" || authType === "bearer" ? 1 : authType === "aws_sigv4" ? 3 : 2,
      },
    ]),
  ),
};

const SHARED = [
  "borderTopColor",
  "borderRadius",
  "paddingLeft",
  "backgroundColor",
  "color",
] as const;

function textFields(document: Document): HTMLElement[] {
  return [...document.querySelectorAll<HTMLElement>("input, textarea")].filter(
    (element) =>
      !element.hasAttribute("readonly") &&
      (element.tagName === "TEXTAREA" ||
        !NOT_TEXT.has((element.getAttribute("type") ?? "text").toLowerCase())),
  );
}

describe("server-rendered pages share one field style", () => {
  for (const [name, page] of Object.entries(PAGES)) {
    for (const scheme of ["light", "dark"] as const) {
      test(`${name} (${scheme}) styles every visible text field like the password field`, () => {
        const dom = new JSDOM(page.render({ locale: "de", scheme }));
        const { document, getComputedStyle } = dom.window;
        const probe = document.createElement("input");
        probe.type = "password";
        document.querySelector("main")?.append(probe);
        const expected = getComputedStyle(probe);
        expect(expected.height).toBe("40px");
        const fields = textFields(document).filter((element) => element !== probe);
        expect(fields).toHaveLength(page.fields);
        for (const field of fields) {
          const actual = getComputedStyle(field);
          const label = field.outerHTML;
          for (const property of SHARED) {
            expect(`${label} ${property}: ${actual[property]}`).toBe(
              `${label} ${property}: ${expected[property]}`,
            );
          }
          if (field.tagName === "INPUT") expect(`${label} ${actual.height}`).toBe(`${label} 40px`);
        }
      });
    }
  }
});

test("the footer names only the product", () => {
  for (const page of Object.values(PAGES)) {
    const html = page.render({ locale: "en", scheme: null });
    const footer = new JSDOM(html).window.document.querySelector('[data-sk-slot="auth-meta"] span');
    expect(footer?.textContent).toBe("SubKit");
  }
});
