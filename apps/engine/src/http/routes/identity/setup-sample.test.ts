import { describe, expect, test } from "bun:test";
import { issueApiKey } from "../../../identity/service.ts";
import { sampleWorkflow } from "../../../onboarding/sample-workflow.ts";
import {
  ctx,
  browserHeaders as headers,
  inviteInto,
  inviteSignIn,
  login,
  setupBrowserMemberships,
} from "../../tests/memberships-fixtures.ts";
import { memberKey } from "../../tests/setup-member-fixtures.ts";

setupBrowserMemberships();

describe("first sample workflow", () => {
  test("a previewed setup sample saves as a draft and opens the existing final card", async () => {
    const owner = await login("setup-sample-final-card");
    const auth = headers(owner);
    const request = async (path: string, body?: unknown) =>
      fetch(ctx.baseUrl + path, {
        method: body === undefined ? "GET" : "POST",
        headers: auth,
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      });
    const created = await request("/v1/conversations", { setup_sample: "tickets" });
    expect(created.status).toBe(201);
    const initial = await created.json();
    const id = initial.conversation.id;
    expect(initial.sample_to_save).toBeDefined();
    const preview = await request(`/v1/conversations/${id}/preview`, {
      environment: "dev",
      preview_only: true,
    });
    expect(preview.status).toBe(200);
    const [saved, retried] = await Promise.all([
      request(`/v1/conversations/${id}/setup-sample/final-run`, {}),
      request(`/v1/conversations/${id}/setup-sample/final-run`, {}),
    ]);
    expect(saved.status).toBe(201);
    const { elicitation_id } = await saved.json();
    expect(elicitation_id).toEqual(expect.any(String));
    expect(retried.status).toBe(201);
    expect(await retried.json()).toEqual({ elicitation_id });
    const conversation = await request(`/v1/conversations/${id}`);
    expect(conversation.status).toBe(200);
    expect(await conversation.json()).toMatchObject({
      conversation: {
        target_workflow_id: expect.any(String),
        status: "awaiting_input",
      },
    });
    const cards = await request(`/v1/conversations/${id}/cards`);
    expect(cards.status).toBe(200);
    expect(await cards.json()).toMatchObject({
      cards: [
        expect.objectContaining({
          elicitation_id,
          kind: "confirm",
          state: "open",
        }),
      ],
    });
    const ordinary = await request("/v1/conversations", {});
    expect(ordinary.status).toBe(201);
    const ordinaryConversation = await ordinary.json();
    const refused = await request(
      `/v1/conversations/${ordinaryConversation.conversation.id}/setup-sample/final-run`,
      {},
    );
    expect(refused.status).toBe(400);
  });

  test("an invited end user previews each first job on sample data without creating a saved workflow", async () => {
    const owner = await login("setup-sample");
    const { auth } = await memberKey(owner.payload.tenant_id, "setup-sample-invited", "enduser");
    const post = (path: string, body: unknown) =>
      fetch(ctx.baseUrl + path, {
        method: "POST",
        headers: { ...auth, "accept-language": "de" },
        body: JSON.stringify(body),
      });
    const expected = {
      invoices: ["2026-01-12_example.org_invoice-1042.pdf"],
      dailyNumbers: { orders: 6, revenue_eur: 150 },
      weekSummary: { completed: ["DEMO-1"], open: ["DEMO-2"] },
      tickets: ["DEMO-12"],
      prices: [{ previous_eur: 25, current_eur: 30, change_eur: 5 }],
      payment: ["DEMO-42"],
    };
    for (const [job, result] of Object.entries(expected)) {
      const created = await post("/v1/conversations", { setup_sample: job });
      expect(created.status).toBe(201);
      const { conversation } = await created.json();
      expect(conversation.target_workflow_id).toBeNull();
      const response = await post(`/v1/conversations/${conversation.id}/preview`, {
        environment: "dev",
        preview_only: true,
      });
      expect(response.status).toBe(200);
      const preview = await response.json();
      expect(preview.data).toMatchObject({ final_output: result });
      expect(preview.ok).toBe(true);
      expect(preview.committed_workflow_id).toBeUndefined();
    }
    expect(
      (
        await post("/v1/conversations", {
          setup_sample: "tickets",
          initial_message: "use live records",
        })
      ).status,
    ).toBe(400);
  });

  test("only an explicitly approved matching sample version can be started by the invited caller", async () => {
    const owner = await login("setup-sample-authority");
    const ownerHeaders = headers(owner);
    const request = async (path: string, auth: Record<string, string>, body?: unknown) =>
      fetch(ctx.baseUrl + path, {
        method: body === undefined ? "GET" : "POST",
        headers: auth,
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      });
    const first = await request("/v1/conversations", ownerHeaders, { setup_sample: "payment" });
    expect(first.status).toBe(201);
    const initial = await first.json();
    expect(initial.sample_to_save.slug).toBe("sample-payment");
    expect(initial.approved_sample_run).toBeUndefined();
    const saved = await request("/v1/workflows/drafts", ownerHeaders, {
      definition: initial.sample_to_save,
    });
    expect(saved.status).toBe(201);
    const draft = await saved.json();
    expect(draft.current_version_id).toBeNull();
    const resumed = await (
      await request("/v1/conversations", ownerHeaders, { setup_sample: "payment" })
    ).json();
    expect(resumed.sample_to_save).toBeUndefined();
    expect(resumed.approved_sample_run).toBeUndefined();
    expect(resumed.sample_for_review).toEqual({
      workflow_id: draft.workflow_id,
      version_id: draft.version_id,
      activation: { expected_current_version_id: null },
    });
    const reviewedPreview = await request(
      `/v1/conversations/${resumed.conversation.id}/preview`,
      ownerHeaders,
      { environment: "dev", preview_only: true },
    );
    expect(reviewedPreview.status).toBe(200);
    const reviewCard = await request(
      `/v1/conversations/${resumed.conversation.id}/setup-sample/final-run`,
      ownerHeaders,
      {},
    );
    expect(reviewCard.status).toBe(201);
    const reviewedConversation = await (
      await request(`/v1/conversations/${resumed.conversation.id}`, ownerHeaders)
    ).json();
    expect(reviewedConversation.conversation.target_workflow_id).toBe(draft.workflow_id);
    const unchangedDraft = await (
      await request(`/v1/workflows/${draft.workflow_id}`, ownerHeaders)
    ).json();
    expect(unchangedDraft.current_version_id).toBeNull();
    expect(unchangedDraft.draft_version_id).toBe(draft.version_id);
    const created = await request("/v1/workflows", ownerHeaders, sampleWorkflow("tickets", "en"));
    expect(created.status).toBe(201);
    const workflow = await created.json();
    const base = `/v1/workflows/${workflow.id}`;
    const version = workflow.current_version_id;
    const { member, auth: restricted } = await memberKey(
      owner.payload.tenant_id,
      "sample-runner",
      "enduser",
    );
    const allowed = await issueApiKey(
      {
        issuer: { kind: "system" },
        tenant_id: owner.payload.tenant_id,
        owner_kind: "user",
        owner_id: member.id,
        allowed_workflows: [workflow.id],
      },
      ctx.db,
    );
    const runner = { ...restricted, authorization: `Bearer ${allowed.plaintext}` };
    const sample = async (auth: Record<string, string>) => {
      const response = await request("/v1/conversations", auth, { setup_sample: "tickets" });
      expect(response.status).toBe(201);
      return response.json();
    };
    const withoutAuthority = await sample(runner);
    expect(withoutAuthority.approved_sample_run).toBeUndefined();
    expect(withoutAuthority.sample_for_review).toBeUndefined();
    const ownerSample = await sample(ownerHeaders);
    expect(ownerSample.sample_for_review).toEqual({
      workflow_id: workflow.id,
      version_id: version,
    });
    expect(ownerSample.approved_sample_run).toBeUndefined();
    const grantVersion = async (
      base: string,
      version: string,
      maxRuns: number,
      activation?: { expected_current_version_id: null },
    ) => {
      const manifest = await (
        await request(`${base}/versions/${version}/authority-preview?environment=dev`, ownerHeaders)
      ).json();
      const grant = await request(`${base}/execution-authorities`, ownerHeaders, {
        workflow_version_id: version,
        execution_environment: "dev",
        expected_manifest_digest: manifest.digest,
        ...manifest.suggested_bounds,
        max_runs: maxRuns,
        ...(activation ? { activation } : {}),
      });
      expect(grant.status).toBe(201);
      return grant.json();
    };
    await grantVersion(
      `/v1/workflows/${draft.workflow_id}`,
      draft.version_id,
      1,
      resumed.sample_for_review.activation,
    );
    const activated = await (
      await request("/v1/conversations", ownerHeaders, { setup_sample: "payment" })
    ).json();
    expect(activated.approved_sample_run).toEqual({
      workflow_id: draft.workflow_id,
      version_id: draft.version_id,
    });
    const paymentRun = await request(
      "/v1/executions",
      { ...ownerHeaders, "x-subkit-environment": "dev" },
      {
        source: "saved",
        ...activated.approved_sample_run,
        hold_writes: false,
        idempotency_key: initial.conversation.id,
      },
    );
    expect(paymentRun.status).toBe(200);
    expect(await paymentRun.json()).toMatchObject({ status: "succeeded", output: ["DEMO-42"] });
    const authority = await grantVersion(base, version, 2);
    expect((await sample(restricted)).approved_sample_run).toBeUndefined();
    const ready = await sample(runner);
    expect(ready.approved_sample_run).toEqual({ workflow_id: workflow.id, version_id: version });
    const run = () =>
      request(
        "/v1/executions",
        { ...runner, "x-subkit-environment": "dev" },
        {
          source: "saved",
          ...ready.approved_sample_run,
          hold_writes: false,
          idempotency_key: ready.conversation.id,
        },
      );
    const started = await run();
    expect(started.status).toBe(200);
    const result = await started.json();
    expect(result).toMatchObject({ status: "succeeded", output: ["DEMO-12"] });
    expect(await (await run()).json()).toMatchObject({
      execution_id: result.execution_id,
      idempotent_replay: true,
    });
    const subject = "sample-invite-browser";
    const email = `${subject}@example.test`;
    const invite = await inviteInto(owner, email);
    expect(
      (await inviteSignIn(invite.invite.plaintext_token, { sub: subject, email })).status,
    ).toBe(302);
    const browser = headers(await login(subject));
    const browserSample = await sample(browser);
    expect(browserSample.approved_sample_run).toEqual(ready.approved_sample_run);
    const browserPreview = await request(
      `/v1/conversations/${browserSample.conversation.id}/preview`,
      browser,
      { environment: "dev", preview_only: true },
    );
    expect(await browserPreview.json()).toMatchObject({
      ok: true,
      data: { final_output: ["DEMO-12"] },
    });
    const browserRun = await request(
      "/v1/executions",
      { ...browser, "x-subkit-environment": "dev" },
      {
        source: "saved",
        ...browserSample.approved_sample_run,
        hold_writes: false,
        idempotency_key: browserSample.conversation.id,
      },
    );
    expect(browserRun.status).toBe(200);
    const finished = await browserRun.json();
    expect(finished).toMatchObject({ status: "succeeded", output: ["DEMO-12"] });
    const chat = await request("/v1/conversations", browser, {
      workflow_id: workflow.id,
      execution_id: finished.execution_id,
    });
    expect(chat.status).toBe(201);
    expect(await chat.json()).toMatchObject({ conversation: { target_workflow_id: workflow.id } });
    const revoke = await request(
      `${base}/execution-authorities/${authority.id}/revoke`,
      ownerHeaders,
      {},
    );
    expect(revoke.status).toBe(200);
    expect((await sample(runner)).approved_sample_run).toBeUndefined();
    const refused = await request(
      "/v1/executions",
      { ...runner, "x-subkit-environment": "dev" },
      {
        source: "saved",
        ...ready.approved_sample_run,
        hold_writes: false,
        idempotency_key: "after-revocation",
      },
    );
    expect(refused.status).toBe(409);

    const changed = { ...sampleWorkflow("prices", "de"), output_transform_function: "return 123;" };
    const changedResponse = await request("/v1/workflows", ownerHeaders, changed);
    expect(changedResponse.status).toBe(201);
    const different = await changedResponse.json();
    await grantVersion(`/v1/workflows/${different.id}`, different.current_version_id, 1);
    const changedSample = await request("/v1/conversations", browser, { setup_sample: "prices" });
    expect(changedSample.status).toBe(201);
    expect((await changedSample.json()).approved_sample_run).toBeUndefined();
  });
});
