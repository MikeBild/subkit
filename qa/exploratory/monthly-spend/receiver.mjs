// Pure helpers for the monthly-spend journey: workflow step definitions and the
// receiver ledger that counts the requests each run causes.
import {stepHeader} from './scan.mjs';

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

// Every non-model step carries its own name in the step header, so the receiver
// counts only requests a workflow step sent on purpose.
const request = (id, connector_id, path, extra = {}) =>
  ({id, kind: 'request', method: 'GET', connector_id, path, headers: {[stepHeader]: id}, ...extra});

export function modelWorkflowSteps({stepConnector, modelStep}) {
  return [
    request('prepare', stepConnector, stepPath('prepare')),
    modelStep,
    request('finished', stepConnector, stepPath('finished'), {depends_on: [modelStep.id]}),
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

// The journey issues every run tag before it submits the run. Requests for a tag
// it never issued are no workflow effect of this journey and count for no run.
export function createLedger() {
  const totals = {prepare: 0, finished: 0, control: 0};
  const runs = new Map();
  return {
    totals,
    issue(run) {
      const input = runInput(run);
      if (!runs.has(run)) runs.set(run, {prepare: 0, finished: 0, control: 0});
      return input;
    },
    issued: run => runs.has(run),
    step(url) {
      const step = parseStep(url);
      if (!step || !runs.has(step.run)) return null;
      totals[step.name]++;
      return {...step, ordinal: ++runs.get(step.run)[step.name]};
    },
    run: run => ({prepare: 0, finished: 0, control: 0, ...runs.get(run)}),
  };
}

// What the journey's HTTP receiver does with one request. Only a GET on
// /<step>/<issued tag> with the matching step header counts.
export function receive(ledger, {method, url, marker}) {
  const parsed = method === 'GET' ? parseStep(url) : null;
  if (!parsed) return {kind: 'ignored'};
  if (!ledger.issued(parsed.run)) return {kind: 'unissued', name: parsed.name};
  if (marker !== parsed.name) return {kind: 'unmarked', ...parsed, absent: marker === undefined};
  return {kind: 'step', step: ledger.step(url)};
}
