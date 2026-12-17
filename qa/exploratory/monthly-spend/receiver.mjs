// Pure helpers for the monthly-spend journey: workflow step definitions and the
// receiver ledger that counts the requests each run causes.
export const STEP_NAMES = ['prepare', 'finished', 'control'];

// Each run carries its own tag, and every non-model step reaches the receiver
// on /<step>/<tag>. The scheduled endpoint-contract scan only probes GET steps
// without placeholders, so it never reaches a counted route.
const RUN_PATTERN = '^[a-z0-9][a-z0-9-]{0,62}$';

export const stepPath = name => '/' + name + '/${input.run}';

export const inputSchema = {
  type: 'object', required: ['run'], additionalProperties: false,
  properties: {run: {type: 'string', minLength: 1, maxLength: 63}},
};

export function runInput(run) {
  if (typeof run !== 'string' || !new RegExp(RUN_PATTERN).test(run))
    throw new Error('run tag must match ' + RUN_PATTERN);
  return {run};
}

const request = (id, connector_id, path, extra = {}) =>
  ({id, kind: 'request', method: 'GET', connector_id, path, ...extra});

export function modelWorkflowSteps({modelConnector, stepConnector, model}) {
  return [
    request('prepare', stepConnector, stepPath('prepare')),
    request('ask', modelConnector, '/v1/responses', {method: 'POST', depends_on: ['prepare'],
      body: {model, input: 'Return a synthetic spend meter result'}}),
    request('finished', stepConnector, stepPath('finished'), {depends_on: ['ask']}),
  ];
}

export function controlWorkflowSteps({stepConnector}) {
  return [request('control', stepConnector, stepPath('control'))];
}

export function parseStep(url) {
  const match = /^\/([a-z]+)\/([^/?#]+)$/.exec(String(url ?? ''));
  if (!match || !STEP_NAMES.includes(match[1])) return null;
  return new RegExp(RUN_PATTERN).test(match[2]) ? {name: match[1], run: match[2]} : null;
}

export function createLedger() {
  const totals = {model: 0, prepare: 0, finished: 0, control: 0};
  const runs = new Map();
  const forRun = run => {
    if (!runs.has(run)) runs.set(run, {prepare: 0, finished: 0, control: 0});
    return runs.get(run);
  };
  return {
    totals,
    model() {
      return ++totals.model;
    },
    step(url) {
      const step = parseStep(url);
      if (!step) return null;
      totals[step.name]++;
      return {...step, ordinal: ++forRun(step.run)[step.name]};
    },
    run: run => ({...forRun(run)}),
  };
}
