import { describe, expect, test } from "bun:test";
import {
  makeStubCtx,
  makeStubDb,
  makeTestPrincipal,
  usePolicyFixture,
} from "../../../tools/tests/_helpers.ts";
import { inspectRecipeTool } from "../inspect-recipe.ts";

usePolicyFixture();

const { db: STUB_DB } = makeStubDb();
const STUB_PRINCIPAL = makeTestPrincipal();
const STUB_CTX = makeStubCtx({ db: STUB_DB, principal: STUB_PRINCIPAL });

describe("inspect_recipe — tool metadata contract", () => {
  test("is read-only (tenant_read) so it cannot trigger a confirmation dialog", () => {
    expect(inspectRecipeTool.category).toBe("tenant_read");
  });

  test("description directs the model to call before clone, not after", () => {
    expect(inspectRecipeTool.description).toMatch(/before cloning/i);
    expect(inspectRecipeTool.use_case).toMatch(/before cloning/i);
    expect(inspectRecipeTool.important_notes?.join(" ")).toMatch(/start_workflow_from_recipe/i);
  });
});

describe("inspect_recipe — execute", () => {
  test("bug #1040: recovering an unknown recipe exposes its actual request path", async () => {
    const missing = await inspectRecipeTool.execute(STUB_CTX, {
      template_slug: "cloudflare",
      recipe_slug: "synthetic-unknown-recipe",
    });
    expect(missing.ok).toBe(false);
    if (missing.ok) return;
    expect(missing.error_code).toBe("connector_recipe_unknown");
    expect(missing.data).toEqual({
      available_recipes: ["verify-token", "list-zones", "list-dns-records"],
    });
    const result = await inspectRecipeTool.execute(STUB_CTX, {
      template_slug: "cloudflare",
      recipe_slug: "list-dns-records",
    });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.data).toMatchObject({
      prerequisites: ["API token with Zone:DNS:Read permission", "Cloudflare zone ID"],
      step_count: 1,
      step_summary: [
        {
          id: "list_dns_records",
          kind: "request",
          notes: "GET /client/v4/zones/${input.zone_id}/dns_records; paginated",
        },
      ],
    });
    expect(result.data).not.toHaveProperty("workflow");
  });

  test("keeps method and URL for recipes with absolute request targets", async () => {
    const result = await inspectRecipeTool.execute(STUB_CTX, {
      template_slug: "firebase",
      recipe_slug: "signin-email-password-then-firestore-read",
    });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const data = result.data as { step_summary: Array<{ notes?: string }> };
    expect(data.step_summary[0]?.notes).toBe(
      "POST https://identitytoolkit.googleapis.com/v1/accounts:signInWithPassword",
    );
  });

  test("returns description + step summary + F1 metadata for a known recipe", async () => {
    const result = await inspectRecipeTool.execute(STUB_CTX, {
      template_slug: "stripe",
      recipe_slug: "list-customers",
    });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const data = result.data as Record<string, unknown>;
    expect(data.template_slug).toBe("stripe");
    expect(data.recipe_slug).toBe("list-customers");
    expect(typeof data.title).toBe("string");
    expect(typeof data.description).toBe("string");
    expect(data.category).toBe("payments");
    expect(Array.isArray(data.tags)).toBe(true);
    expect(["beginner", "intermediate", "advanced"]).toContain(data.difficulty as string);
    expect(typeof data.estimated_setup_minutes).toBe("number");
    expect(Array.isArray(data.prerequisites)).toBe(true);
    expect(Array.isArray(data.intent_keywords)).toBe(true);
    expect(Array.isArray(data.required_connectors)).toBe(true);
    expect(typeof data.version).toBe("string");
    expect(data.author).toBe("subkit-builtin");
    expect(typeof data.step_count).toBe("number");
    expect(Array.isArray(data.step_summary)).toBe(true);
    const steps = data.step_summary as Array<{ id: string; kind: string }>;
    for (const s of steps) {
      expect(typeof s.id).toBe("string");
      expect(typeof s.kind).toBe("string");
    }
  });

  test("rejects unknown template with the standard error_code", async () => {
    const result = await inspectRecipeTool.execute(STUB_CTX, {
      template_slug: "definitely-not-a-template",
      recipe_slug: "x",
    });
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.error_code).toBe("connector_template_unknown");
  });

  test("rejects unknown recipe and surfaces the available recipe slugs", async () => {
    const result = await inspectRecipeTool.execute(STUB_CTX, {
      template_slug: "stripe",
      recipe_slug: "absolutely-not-a-recipe",
    });
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.error_code).toBe("connector_recipe_unknown");
    const data = result.data as { available_recipes: string[] };
    expect(Array.isArray(data.available_recipes)).toBe(true);
    expect(data.available_recipes).toContain("list-customers");
  });
});
