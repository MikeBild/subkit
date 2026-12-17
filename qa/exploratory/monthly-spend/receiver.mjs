// Pure helpers for the monthly-spend journey: workflow step definitions and the
// receiver ledger that counts the requests each run causes.
export const STEP_NAMES = ['prepare', 'finished', 'control'];

export const stepPath = name => '/' + name;

export const runInput = () => ({});

export const inputSchema = undefined;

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
  const name = String(url ?? '').slice(1);
  return STEP_NAMES.includes(name) ? {name, run: null} : null;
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
