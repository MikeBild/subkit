import { expect, test } from "bun:test";

const { withFixtureConsent } = await import(
  new URL("../lib/functional-connector-consent.mjs", import.meta.url).href
);

const grant = {
  class: "egress",
  area: "graphql",
  connector_id: "fixture",
  operation: "query",
  mode: "allow",
};
const denied = () => ({
  result: {
    status: 409,
    body: { code: "approval_required", details: { reason: { class: "egress" } } },
  },
  hits: [] as unknown[],
});

for (const fails of [false, true]) {
  test(`fixture consent preserves unrelated concurrent rules on ${fails ? "failure" : "success"}`, async () => {
    const unrelated = { ...grant, connector_id: "unrelated" };
    const concurrent = { ...grant, connector_id: "concurrent" };
    let rules = [unrelated];
    let revision = 7;
    const journey = {
      prefix: () => "/cockpit/i/fixture/api",
      ok: async (path: string, options: { session: boolean }) => {
        expect(path).toBe("/cockpit/i/fixture/api/v1/workspace/approval-rules");
        expect(options.session).toBe(true);
        return { tenant_id: "isolated", revision, rules: structuredClone(rules) };
      },
      api: async (
        _path: string,
        options: {
          session: boolean;
          method: string;
          body: {
            expected_tenant_id: string;
            revision: number;
            adopt: unknown[];
            rules: (typeof grant)[];
          };
        },
      ) => {
        expect(options.session).toBe(true);
        expect(options.method).toBe("PUT");
        expect(options.body.expected_tenant_id).toBe("isolated");
        expect(options.body.revision).toBe(revision);
        expect(options.body.adopt).toEqual([]);
        rules = options.body.rules;
        revision++;
        return { status: 200 };
      },
    };
    const run = withFixtureConsent(journey, denied(), [grant], async () => {
      expect(rules).toEqual([unrelated, grant]);
      rules.push(concurrent);
      revision++;
      if (fails) throw new Error("fixture failed");
    });
    if (fails) await expect(run).rejects.toThrow("fixture failed");
    else expect((await run).cleanup.status).toBe(200);
    expect(rules).toEqual([unrelated, concurrent]);
  });
}

test("no operator rule writes or functional checks when consent is absent or delivered", async () => {
  for (const change of [
    (d: ReturnType<typeof denied>) => {
      d.result.status = 200;
    },
    (d: ReturnType<typeof denied>) => {
      d.result.body.code = "forbidden";
    },
    (d: ReturnType<typeof denied>) => {
      d.result.body.details.reason.class = "write";
    },
    (d: ReturnType<typeof denied>) => {
      d.hits.push({ path: "/leak" });
    },
  ]) {
    const d = denied();
    change(d);
    let writes = 0,
      calls = 0;
    await expect(
      withFixtureConsent(
        {
          prefix: () => "/fixture",
          ok: async () => {
            writes++;
            return {};
          },
        },
        d,
        [grant],
        async () => {
          calls++;
        },
      ),
    ).rejects.toThrow();
    expect(writes).toBe(0);
    expect(calls).toBe(0);
  }
});
