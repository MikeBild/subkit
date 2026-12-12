export function preview(version: string, environment: string, eligible: boolean, choice: boolean) {
  return {
    digest: "digest",
    eligible_for_repeated_runs: eligible,
    preparation_required: false,
    approval_carries_over: false,
    unavailable_steps: [],
    schedules: [],
    environments: {
      dev: { possible: true, reasons: [] },
      prod: choice
        ? { possible: true, reasons: [] }
        : {
            possible: false,
            reasons: [
              {
                code: "connector_missing",
                step_id: "read_news",
                connector_id: "11111111-1111-4111-8111-111111111111",
                connector_name: "News",
              },
            ],
          },
    },
    recommended_environment: choice
      ? { environment: "prod", reason: "started_manually" }
      : { environment: "dev", reason: "only_possible" },
    boundary_growth: [],
    suggested_bounds: { valid_from: "2026-01-01T00:00:00.000Z" },
    execution_shape: { requests: [], iterations: [] },
    request_refusals: eligible ? [] : [{ step_id: "read_news", reason: "no_boundary" }],
    storage_refusals: [],
    manifest: {
      workflow_id: "wf-grant",
      workflow_version_id: version,
      execution_environment: environment,
      effects: [],
      issues: eligible ? [] : [{ step_id: "read_news", code: "dynamic_request" }],
    },
  };
}

export const proposal = {
  step_id: "read_news",
  boundary: {
    variables: { "input.lang": { enum: ["de", "en"] } },
    max_body_bytes: 0,
    max_calls: 4,
  },
  request: {
    method: "GET",
    origin: "https://api.example.test",
    segments: ["", "v1", "news"],
    variables: { "input.lang": { enum: ["de", "en"] } },
    query: { fixed: {}, variable: [{ key: "lang", var: "input.lang" }] },
    max_body_bytes: 0,
    max_calls: 4,
  },
  evidence: {
    observations: 2,
    sample: "https://api.example.test/v1/news",
    newest_at: "2026-01-01T00:00:00.000Z",
    kind: "sent",
  },
};
