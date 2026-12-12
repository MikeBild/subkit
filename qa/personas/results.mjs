import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';

export const evidence = process.env.QA_RUNTIME + '/evidence';
export const personas = JSON.parse(readFileSync(new URL('./personas.json', import.meta.url), 'utf8'));

const contracts = {
  'first-cockpit': [
    ['en-authenticate', 'Authenticate a new English desktop session', 'English sign-in control and document language are displayed.'],
    ['en-navigation', 'Open the English Inbox without horizontal overflow', 'Inbox navigation and heading are visible and viewport fits.'],
    ['de-authenticate', 'Authenticate a new German mobile session', 'German sign-in control and document language are displayed.'],
    ['de-navigation', 'Open the German Inbox without horizontal overflow', 'Inbox navigation and heading are visible and viewport fits.'],
  ],
  'draft-author': [
    ['create', 'Create a synthetic draft as a member', 'Draft has version 1 and no active version.'],
    ['edit', 'Edit the draft transform', 'Draft advances to version 2 with a changed digest.'],
    ['reload', 'Read the edited draft back', 'Version, transform and inactive state persist.'],
  ],
  'returning-operator': [
    ['open-fresh-browser-session', 'Start a fresh operator browser session', 'A new session can authenticate.'],
    ['recover-draft', 'Recover the saved draft in Cockpit', 'The same draft/version is visible in the workflow list.'],
  ],
  'human-reviewer': [
    ['prepare-two-person-review', 'Prepare two-user pair approval', 'Pair approval policy is persisted.'],
    ['configure-local-fixture', 'Configure the isolated notice fixture', 'Permissive development egress is observed.'],
    ['decline', 'Decline the first approval request', 'Declined authority cannot deliver a notice.'],
    ['approve-and-run-once', 'Approve renewed request and execute once', 'Approved authority completes exactly one delivery.'],
    ['verify-limit-and-audit', 'Verify authority limit and audit trail', 'Second run is refused and expected audit actions exist.'],
  ],
  'cli-mcp-reader': [
    ['read-cli-and-mcp', 'Read one completed execution from CLI and MCP', 'Both surfaces report the same succeeded execution and workflow.'],
  ],
  observer: [
    ['sign-in-as-viewer', 'Authenticate a read-only viewer', 'Viewer session starts successfully.'],
    ['read-result', 'Read completed run detail as viewer', 'UI and API report the same succeeded workflow result.'],
  ],
  'schedule-planner': [
    ['create-distant-dev-schedule', 'Create a distant UTC development schedule', 'Schedule is active and stored.'],
    ['pause', 'Pause the schedule', 'The only schedule is paused without cron change.'],
    ['resume', 'Resume the schedule', 'The same single schedule resumes without cron change.'],
  ],
};

let active = null;
const now = () => new Date().toISOString();
function file(id) { return evidence + '/' + id + '.json'; }
function safe(value) {
  if (value === null || ['boolean', 'number'].includes(typeof value)) return value;
  if (typeof value === 'undefined') return { type: 'undefined' };
  if (typeof value === 'string') return { type: 'string', length: value.length, sha256: createHash('sha256').update(value).digest('hex') };
  if (value instanceof RegExp) return { type: 'regexp', source: value.source, flags: value.flags };
  if (Array.isArray(value)) return { type: 'array', length: value.length, items: value.slice(0, 10).map(safe) };
  if (typeof value === 'object') return { type: 'object', keys: Object.keys(value).sort().slice(0, 30) };
  return { type: typeof value };
}
function aggregate() {
  const cases = readdirSync(evidence)
    .filter(name => name.endsWith('.json') && name !== 'spec-results.json' && name !== 'runner.json')
    .map(name => JSON.parse(readFileSync(evidence + '/' + name, 'utf8')))
    .filter(result => result.case_id)
    .map(result => ({ id: result.case_id, title: result.persona.goal, status: result.status, steps: result.steps }));
  writeFileSync(evidence + '/spec-results.json', JSON.stringify({ schema_version: '1.0', release: process.env.QA_RELEASE_TAG, generated_at: now(), cases }, null, 2) + '\n');
}
function persist(result) {
  result.updated_at = now();
  writeFileSync(file(result.case_id), JSON.stringify(result, null, 2) + '\n');
  aggregate();
}
function load(id) { return JSON.parse(readFileSync(file(id), 'utf8')); }
function stepFor(result, stepId) {
  const step = result.steps.find(row => row.id === stepId);
  if (!step) throw new Error('Unknown persona contract step: ' + result.case_id + '/' + stepId);
  return step;
}
export function startCase(caseId) {
  active = { caseId, stepId: null };
  const result = load(caseId);
  result.status = 'running';
  persist(result);
}
function completeObservedStep(result) {
  if (!active?.stepId) return;
  const step = stepFor(result, active.stepId);
  if (step.status === 'running' && step.actual.comparisons.length > 0) step.status = 'passed';
}
export function beginStep(stepId) {
  if (!active) throw new Error('No active persona case');
  const result = load(active.caseId);
  completeObservedStep(result);
  active.stepId = stepId;
  const step = stepFor(result, stepId);
  if (step.status === 'unexecuted') { step.status = 'running'; step.started_at = now(); }
  persist(result);
}
export function recordComparison(operator, expected, actual, passed) {
  if (!active?.stepId) throw new Error('No active persona contract step');
  const result = load(active.caseId);
  const step = stepFor(result, active.stepId);
  step.actual.comparisons.push({ operator, expected: safe(expected), actual: safe(actual), passed, observed_at: now() });
  if (!passed) {
    step.status = 'failed';
    result.status = 'failed';
  }
  persist(result);
}
export function recordEvidence(data, observation) {
  if (!active?.stepId) return;
  const result = load(active.caseId);
  stepFor(result, active.stepId).evidence.push({ observed_at: now(), observation, value: safe(data) });
  persist(result);
}
export function finishCase(caseId, status, diagnostic) {
  const result = load(caseId);
  if (status === 'passed') {
    completeObservedStep(result);
  } else if (active?.stepId) {
    const current = stepFor(result, active.stepId);
    if (current.status === 'running') {
      current.status = diagnostic?.kind === 'AssertionError' ? 'failed' : 'inconclusive';
    }
  }
  result.status = status;
  result.finished_at = now();
  if (diagnostic) result.diagnostic = safe(diagnostic);
  persist(result);
  active = null;
}
if (process.argv[2] === 'prepare') {
  mkdirSync(evidence, { recursive: true });
  for (const [case_id, persona] of Object.entries(personas)) {
    const result = {
      schema_version: '1.0', release: process.env.QA_RELEASE_TAG, case_id,
      journey: case_id,
      persona: { role: persona.role, goal: persona.goal, starting_state: persona.starting_state },
      status: 'unexecuted',
      steps: (contracts[case_id] ?? []).map(([id, action, expected]) => ({
        case_id, id, action, expected, actual: { comparisons: [] },
        status: 'unexecuted', evidence: [],
      })),
    };
    persist(result);
  }
}