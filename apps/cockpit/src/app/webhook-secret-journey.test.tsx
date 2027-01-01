import { expect } from "bun:test";
import type { Locale } from "@/lib/i18n";
import { journeys, json, mount } from "./journey-fixtures";
import { ALL_PERMISSIONS, WORKFLOW, workflow } from "./workspace-journey-fixtures";

const isolated = journeys(import.meta.path);

const HOOK = "99999999-9999-4999-8999-999999999913";
const SECRET = "test-only-cockpit-signing-key";
const PAGE = `/workflows/${WORKFLOW}#workflow-section-use`;
const CARD = "workflow-invocation-tab-webhook";
const FIELD = "webhook-secret-0";

interface HookState {
  signed: boolean;
  secret_missing: boolean;
}

function invocation(hook: HookState) {
  return {
    workflow_id: WORKFLOW,
    slug: workflow.slug,
    invalid: false,
    base_url: null,
    http: {
      method: "POST",
      path: "/v1/executions",
      url: null,
      headers: [],
      body: { source: "saved", workflow_id: WORKFLOW, input: {} },
      snippets: null,
    },
    visibility: { hooks: true, schedules: true },
    hooks: [
      {
        id: HOOK,
        slug: "wf-github",
        path: "/v1/hooks/wf-github",
        url: null,
        verifier: hook.signed ? "github" : "standard",
        signed: hook.signed,
        signing_headers: hook.signed ? ["x-hub-signature-256"] : [],
        secret_missing: hook.secret_missing,
        hmac: null,
        state: "active",
        environment: "prod",
      },
    ],
    mcp: {
      tool_name: "wf_github",
      fallback: { tool_name: "run_workflow", arguments: { workflow: workflow.slug, input: {} } },
    },
    schedules: [],
    cli: { command: `subkit workflows run ${workflow.slug}`, environment: "dev" },
    input: { source: "none", schema: null, sample: {} },
    output: { schema: null },
    authority: { dev: "held_preview_only", prod: "live_run_allowed" },
    webhook_input_shape: {},
  };
}

function scenario(initial: HookState, refuse = false) {
  let hook = initial;
  const bodies: unknown[] = [];
  return {
    bodies,
    routes: {
      [`/v1/workflows/${WORKFLOW}`]: () => ({
        ...workflow,
        operating_status: "ready",
        definition: { name: workflow.name, steps: [] },
      }),
      [`/v1/workflows/${WORKFLOW}/invocation`]: () => invocation(hook),
      [`PUT /v1/webhooks/inbound/${HOOK}/secret`]: (_url: URL, init: RequestInit | undefined) => {
        bodies.push(JSON.parse(String(init?.body ?? "{}")));
        if (refuse) return json({ code: "internal", message: "unavailable" }, 500);
        hook = { ...hook, secret_missing: false };
        return { id: HOOK, secret_missing: false };
      },
    },
  };
}

const MISSING = { signed: true, secret_missing: true };

async function setMissingSecret(locale: Locale) {
  const flow = scenario(MISSING);
  const app = await mount(PAGE, { locale, permissions: ALL_PERMISSIONS, routes: flow.routes });
  expect(app.find(CARD)?.textContent).toContain(app.t("webhookSecret.missing"));
  await app.click(CARD);
  expect(app.find("webhook-secret-0-missing")?.textContent).toContain(
    app.t("webhookSecret.missingLine"),
  );
  expect(app.find(FIELD)?.getAttribute("type")).toBe("password");
  expect(app.text()).toContain(app.t("webhookSecret.set"));

  await app.click("webhook-secret-0-save");
  expect(app.find("webhook-secret-0-error")?.textContent).toBe(app.t("webhookSecret.empty"));
  expect(flow.bodies).toEqual([]);

  await app.fill(FIELD, ` ${SECRET}\n`);
  await app.click("webhook-secret-0-save");
  expect(flow.bodies).toEqual([{ secret: SECRET }]);
  expect(app.text()).toContain(app.t("webhookSecret.saved"));
  expect(app.find("webhook-secret-0-missing")).toBeNull();
  expect((app.find(FIELD) as HTMLInputElement | null)?.value).toBe("");
  expect(app.find(CARD)?.textContent).not.toContain(app.t("webhookSecret.missing"));
  expect(app.text()).not.toContain(SECRET);
  expect(app.missingKeys()).toEqual([]);
}

isolated("Webhook secret (de) › set the missing signing secret", () => setMissingSecret("de"));

isolated("Webhook secret (en) › set the missing signing secret", () => setMissingSecret("en"));

async function separateNames(locale: Locale) {
  const app = await mount(PAGE, {
    locale,
    permissions: ALL_PERMISSIONS,
    routes: scenario(MISSING).routes,
  });
  await app.click(CARD);
  const field = app.find(FIELD) as HTMLInputElement | null;
  expect([...(field?.labels ?? [])].map((label) => label.textContent)).toEqual([
    app.t("webhookSecret.set"),
  ]);
  expect(app.find(`${FIELD}-help`)?.getAttribute("aria-label")).toBe(
    `${app.t("pattern.help")}: ${app.t("webhookSecret.set")}`,
  );
}

isolated("bug #1820 (de) › the secret field and its help button have different names", () =>
  separateNames("de"),
);

isolated("bug #1820 (en) › the secret field and its help button have different names", () =>
  separateNames("en"),
);

isolated("Webhook secret › a refused save keeps the warning and the typed value", async () => {
  const flow = scenario(MISSING, true);
  const app = await mount(PAGE, { permissions: ALL_PERMISSIONS, routes: flow.routes });
  await app.click(CARD);
  await app.fill(FIELD, SECRET);
  await app.click("webhook-secret-0-save");
  expect(flow.bodies).toHaveLength(1);
  expect(app.text()).toContain(app.t("webhookSecret.failed"));
  expect(app.find("webhook-secret-0-missing")).not.toBeNull();
  expect((app.find(FIELD) as HTMLInputElement | null)?.value).toBe(SECRET);
});

isolated("Webhook secret › a reader sees the missing secret but no field", async () => {
  const app = await mount(PAGE, {
    permissions: ["workflow:read", "inbound_hook:read"],
    routes: scenario(MISSING).routes,
  });
  expect(app.find(CARD)?.textContent).toContain(app.t("webhookSecret.missing"));
  await app.click(CARD);
  expect(app.find("webhook-secret-0-missing")?.textContent).toContain(
    app.t("webhookSecret.askEditor"),
  );
  expect(app.find(FIELD)).toBeNull();
});

isolated("Webhook secret › an unsigned webhook asks for no secret", async () => {
  const app = await mount(PAGE, {
    permissions: ALL_PERMISSIONS,
    routes: scenario({ signed: false, secret_missing: false }).routes,
  });
  expect(app.find(CARD)?.textContent).not.toContain(app.t("webhookSecret.missing"));
  await app.click(CARD);
  expect(app.find("workflow-invocation-hook-0")).not.toBeNull();
  expect(app.find(FIELD)).toBeNull();
});
