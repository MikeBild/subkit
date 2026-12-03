import assert from 'node:assert/strict';
import {readFileSync, writeFileSync} from 'node:fs';
import {createServer} from 'node:http';
import {setTimeout as delay} from 'node:timers/promises';
import {chromium} from 'playwright';
import {checkPartialRepair} from '../partial-workflow-repair/journey.mjs';
import {checkSingleStepScope} from '../single-step-scope/journey.mjs';

const base = new URL(process.env.QA_BASE);
assert.equal(base.hostname, '127.0.0.1');
const archiveRerun = process.env.QA_WORKFLOW_ARCHIVED_RERUN === '1';
const unsafeRerun = process.env.QA_UNSAFE_WORKFLOW_RERUN === '1';
const heldHistory = process.env.QA_HELD_WORKFLOW_HISTORY === '1';
const singleStepScope = process.env.QA_SINGLE_STEP_SCOPE === '1';
const partialRepair = process.env.QA_PARTIAL_WORKFLOW_REPAIR === '1';
const firstApprovalRemedy = process.env.QA_FIRST_APPROVAL_REMEDY === '1';
const report = {
  id: 'workflow-review-retain-approval-after-effect-narrowing',
  expected: 'Removing one reviewed external effect permits the newly published version to send its remaining approved request without another grant.',
  ...(archiveRerun && {
    id: 'workflow-history-refuse-rerun-after-archive',
    expected: 'Cockpit refuses rerun after archival. The original execution remains readable and no new run or delivery is created.',
  }),
  ...(unsafeRerun && {
    id: 'workflow-history-review-unsafe-rerun-without-duplicate-delivery',
    expected: 'Review repeat creates a linked prepared execution with held writes and delivers neither original POST again.',
  }),
  ...(heldHistory && {
    id: 'workflow-schedule-history-coalesces-same-held-reason',
    expected: 'Multiple real schedule times held for the same missing approval appear as one counted history entry without any execution or receipt.',
  }),
  ...(firstApprovalRemedy && {
    id: 'workflow-schedule-history-distinguishes-first-approval-from-renewal',
    expected: 'A schedule on a workflow that has never been approved is identified as requiring its first approval. Renewal language applies to a prior grant that no longer applies.',
  }),
  ...(partialRepair && {
    id: 'workflow-repair-apply-only-selected-change-after-reopen',
    expected: 'The reopened two-change repair applies only the selected edit in the conversation draft and changes no published workflow version.',
  }),
  ...(singleStepScope && {
    id: 'workflow-single-step-debugger-replays-supplied-upstream-scope',
    expected: 'The isolated step consumes the supplied upstream scope and reproduces the persisted projection from the same step inside the full draft.',
  }),
  status: 'inconclusive',
  observations: [],
};
const effects = [];
const server = createServer(async (request, response) => {
  let body = '';
  for await (const chunk of request) body += chunk;
  effects.push({path: request.url, method: request.method, body});
  response.writeHead(200, {'content-type': 'application/json'}).end('{"receipt":"synthetic-delivery"}');
});
let key;
let browser;
let stage = 'bootstrap';
async function api(path, {method = 'GET', body, expect = 200, page} = {}) {
  const headers = {'content-type': 'application/json', 'x-subkit-environment': 'dev'};
  const options = {method, headers, body: body === undefined ? undefined : JSON.stringify(body)};
  const result = page ? await page.evaluate(async ({path, options}) => {
    const session = await (await fetch('/v1/cockpit/bootstrap')).json();
    options.headers['x-subkit-csrf'] = session.csrf_token;
    const response = await fetch(path, {...options, signal: AbortSignal.timeout(10000)});
    return {http: response.status, data: await response.json().catch(() => null)};
  }, {path, options}) : await fetch(new URL(path, base), {
    ...options, headers: {...headers, ...(key && {authorization: 'Bearer ' + key})},
    signal: AbortSignal.timeout(10000),
  }).then(async response => ({http: response.status, data: await response.json().catch(() => null)}));
  report.observations.push({stage, path, method, http: result.http, code: result.data?.code});
  if (expect !== null) assert.equal(result.http, expect, method + ' ' + path + ' ' + (result.data?.code ?? ''));
  return result.data;
}

async function login(auth) {
  const page = await browser.newPage({locale: 'en-US', viewport: {width: 1440, height: 960}});
  page.setDefaultTimeout(10000);
  await page.goto(base.href);
  await page.getByTestId('auth-provider-api-key').click();
  const input = page.locator('input[name=api_key]');
  await input.fill(auth);
  await input.locator('xpath=ancestor::form').locator('button[type=submit]').click();
  await page.waitForURL(/\/cockpit(?:[/?#]|$)/);
  const skip = page.getByTestId('setup-skip').filter({visible: true}).first();
  if (await skip.waitFor({timeout: 3500}).then(() => true, () => false)) await skip.click();
  return page;
}

try {
  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', resolve);
  });
  const bootstrap = await api('/v1/bootstrap/complete', {method: 'POST', body: {
    token: readFileSync('bootstrap-token', 'utf8'), admin_email: 'qa-owner@example.test',
    tenant_name: 'Synthetic notice workspace', llm_provider: 'openai',
    llm_api_key: 'synthetic-offline', llm_model: 'qa-offline',
  }});
  key = bootstrap.api_key;
  const owner = (await api('/v1/identity/api-keys', {method: 'POST', expect: 201, body: {
    owner_kind: 'user', owner_id: bootstrap.user_id, name: 'Disposable workflow reviewer',
    expires_at: new Date(Date.now() + 30 * 60_000).toISOString(),
  }})).plaintext_key;
  await api('/v1/settings/egress.mode', {method: 'PUT', body: {value: 'permissive'}});
  for (let i = 0; i < 15; i++) {
    if ((await api('/v1/settings/egress.mode')).value === 'permissive') break;
    if (i === 14) throw Error('Loopback egress setting did not apply');
    await delay(500);
  }
  browser = await chromium.launch({executablePath: process.env.QA_CHROMIUM_EXECUTABLE});
  const reviewer = await login(owner);
  if (singleStepScope) {
    stage = 'compare-isolated-step-to-draft';
    await checkSingleStepScope({api, report});
  } else if (partialRepair) {
    stage = 'review-selected-repair';
    await checkPartialRepair({api, login, owner, report, reviewer, base});
  } else {
    const receiver = await api('/v1/connectors', {method: 'POST', expect: 201, body: {
      name: 'Synthetic notice receiver', slug: 'synthetic-notice-receiver', driver: 'http',
      environment: 'dev', auth_type: 'none', base_url: 'http://127.0.0.1:' + server.address().port,
    }});
    const step = id => ({
      id, kind: 'request', method: 'POST', path: '/' + id, connector_id: receiver.id,
      body: {notice: id}, boundary: {variables: {}, max_body_bytes: 4096, max_calls: 1},
    });
    const definition = {
      name: 'Synthetic notice dispatch', slug: 'synthetic-notice-dispatch',
      steps: [step('primary'), step('secondary')],
    };
    stage = 'approve-baseline';
    const first = await api('/v1/workflows/drafts', {method: 'POST', expect: 201, body: {definition}});
    const path = '/v1/workflows/' + first.workflow_id;
    const preview = version => api(path + '/versions/' + version + '/authority-preview?environment=dev');
    const authorityPath = path + '/execution-authorities';
    const activate = (version, previous, manifest, page) => api(path + '/activate-draft', {
      page, method: 'POST', body: {
        workflow_version_id: version, expected_current_version_id: previous,
        expected_manifest_digest: manifest.digest, execution_environment: 'dev',
      },
    });
    const baselinePreview = await preview(first.version_id);
    report.baselineActivation = await activate(first.version_id, null, baselinePreview, reviewer);
    if (heldHistory) {
      stage = 'wait-for-due-times';
      if (firstApprovalRemedy) {
        report.approvalsBefore = (await api(authorityPath)).items;
        assert.deepEqual(report.approvalsBefore, []);
      }
      const schedule = await api('/v1/schedules', {method: 'POST', expect: 201, body: {
        workflow_id: first.workflow_id, cron: '*/10 * * * * *', timezone: 'UTC',
        execution_mode: 'dev', input: {},
      }});
      report.schedule = {id: schedule.id, cron: schedule.cron, createdAt: new Date().toISOString()};
      const history = async () => (await api(path + '/schedule-occurrences')).items;
      const held = rows => rows.filter(row => row.state === 'held');
      let rows;
      for (let i = 0; i < 80; i++) {
        rows = await history();
        if (held(rows).reduce((sum, row) => sum + Math.max(1, row.skipped_count), 0) >= 2) break;
        await delay(2200);
      }
      await api('/v1/schedules/' + schedule.id, {method: 'PUT', body: {paused: true}});
      report.history = await history();
      report.executionIds = (await api('/v1/executions?workflow_id=' + first.workflow_id)).items.map(row => row.id);
      assert.deepEqual(report.executionIds, []);
      assert.deepEqual(effects, []);
      const occurrences = held(report.history);
      assert.equal(occurrences.length, 1);
      assert.ok(occurrences[0].skipped_count >= 2);
      assert.equal(occurrences[0].execution_id, null);
      stage = 'reopen-schedule-history';
      await reviewer.context().close();
      const reader = await login(owner);
      await reader.goto(new URL('/cockpit/workflows/' + first.workflow_id, base).href);
      await reader.getByRole('tab', {name: 'Schedule', exact: true}).click();
      const historySection = reader.getByTestId('schedule-history');
      await historySection.getByText(/Stands for [0-9]+ scheduled times/i).waitFor();
      report.cockpit = await historySection.innerText();
      await reader.screenshot({path: 'evidence/cockpit-held-history.png', mask: [reader.locator('input, textarea')]});
      assert.match(report.cockpit, new RegExp('Stands for ' + occurrences[0].skipped_count + ' scheduled times', 'i'));
      if (firstApprovalRemedy) {
        report.approvalsAfter = (await api(authorityPath)).items;
        assert.deepEqual(report.approvalsAfter, []);
        if (/the approval no longer applies\. Renew it/i.test(report.cockpit)) report.status = 'failed';
        else if (/this version has no approval/i.test(report.cockpit)) report.status = 'passed';
      } else {
        report.status = 'passed';
      }
    } else {
      const grant = await api(authorityPath, {page: reviewer, method: 'POST', expect: 201, body: {
        workflow_version_id: first.version_id, execution_environment: 'dev',
        expected_manifest_digest: baselinePreview.digest,
        valid_from: baselinePreview.suggested_bounds.valid_from, valid_until: null, max_runs: null,
      }});
      report.originalGrantId = grant.id;
      const run = async (label, page) => {
        const start = await api('/v1/executions', {method: 'POST', expect: null, page, body: {
          source: 'saved', workflow_id: first.workflow_id, input: {}, idempotency_key: label,
        }});
        const id = start?.execution_id ?? start?.id;
        if (!id) return {code: start?.code};
        let state;
        for (let i = 0; i < 60; i++) {
          state = await api('/v1/executions/' + id);
          if (!['queued', 'pending', 'running'].includes(state.status)) break;
          await delay(250);
        }
        return {id, status: state.status, version: state.workflow_version_id,
          authority: state.execution_authority_id, effects: effects.slice()};
      };
      stage = 'baseline-live-control';
      report.baseline = await run('baseline', reviewer);
      assert.deepEqual(effects.map(effect => effect.path), ['/primary', '/secondary']);
      assert.equal(report.baseline.version, first.version_id);
      assert.ok(report.baseline.authority);
      if (unsafeRerun) {
        stage = 'review-repeat';
        await reviewer.context().close();
        const reopened = await login(owner);
        const oldPath = '/v1/executions/' + report.baseline.id;
        await reopened.goto(new URL('/cockpit/runs/' + report.baseline.id, base).href);
        const rerun = reopened.getByTestId('run-rerun-open').filter({visible: true}).first();
        await rerun.waitFor();
        report.button = await rerun.innerText();
        await reopened.screenshot({path: 'evidence/cockpit-review-repeat.png', mask: [reopened.locator('input, textarea')]});
        const [response] = await Promise.all([
          reopened.waitForResponse(r => r.request().method() === 'POST' && new URL(r.url()).pathname === oldPath + '/rerun'),
          rerun.click(),
        ]);
        const body = await response.json();
        report.rerun = {http: response.status(), input: response.request().postDataJSON(), id: body.execution_id, code: body.code};
        assert.ok(body.execution_id);
        const newPath = '/v1/executions/' + body.execution_id;
        let detail;
        for (let i = 0; i < 60; i++) {
          detail = await api(newPath);
          if (!['queued', 'running', 'pending'].includes(detail.status)) break;
          await delay(250);
        }
        report.prepared = {id: detail.id, status: detail.status, version: detail.workflow_version_id,
          held: detail.hold_writes, parent: detail.parent_execution_id, rerunOf: detail.source_ref?.rerun_of,
          verdict: detail.outcome?.verdict};
        report.steps = (await api(newPath + '/steps')).items.map(row => ({key: row.step_key, held: row.held, status: row.status}));
        const original = await api(oldPath);
        report.originalReadback = {id: original.id, status: original.status, authority: original.execution_authority_id};
        assert.equal(report.button.trim(), 'Review repeat');
        assert.equal(report.prepared.held, true);
        assert.equal(report.prepared.parent, report.baseline.id);
        assert.equal(report.prepared.rerunOf, report.baseline.id);
        assert.equal(report.prepared.version, report.baseline.version);
        assert.equal(report.originalReadback.status, 'succeeded');
        assert.deepEqual(report.steps.filter(row => row.held).map(row => row.key).sort(), ['primary', 'secondary']);
        assert.deepEqual(effects, report.baseline.effects);
        report.status = 'passed';
      } else if (archiveRerun) {
        stage = 'archive-and-reopen';
        const oldPath = '/v1/executions/' + report.baseline.id;
        const original = async () => {
          const row = await api(oldPath);
          return {id: row.id, status: row.status, version: row.workflow_version_id,
            trace: row.trace_id, result: row.result_markdown};
        };
        const history = async () => (await api('/v1/executions?workflow_id=' + first.workflow_id)).items.map(row => row.id);
        report.original = await original();
        report.historyBefore = await history();
        await api(path + '/metadata', {method: 'PATCH', body: {lifecycle: 'archived'}});
        report.lifecycle = (await api(path)).lifecycle;
        assert.equal(report.lifecycle, 'archived');
        await reviewer.context().close();
        const reopened = await login(owner);
        await reopened.goto(new URL('/cockpit/runs/' + report.baseline.id, base).href);
        const rerun = reopened.getByTestId('run-rerun-open').filter({visible: true}).first();
        await rerun.waitFor();
        const [response] = await Promise.all([
          reopened.waitForResponse(r => r.request().method() === 'POST' && new URL(r.url()).pathname === oldPath + '/rerun'),
          rerun.click(),
        ]);
        const body = await response.json();
        report.rerun = {status: response.status(), code: body.code, executionId: body.execution_id};
        const message = reopened.getByText('The workflow is archived. Nothing was run.', {exact: true}).first();
        await message.waitFor();
        report.cockpit = await message.innerText();
        await reopened.screenshot({path: 'evidence/cockpit-archived-rerun.png', mask: [reopened.locator('input, textarea')]});
        report.originalAfter = await original();
        report.historyAfter = await history();
        assert.equal(report.rerun.code, 'workflow_archived');
        assert.equal(report.rerun.executionId, undefined);
        assert.deepEqual(report.originalAfter, report.original);
        assert.deepEqual(report.historyAfter, report.historyBefore);
        assert.deepEqual(effects, report.baseline.effects);
        report.status = 'passed';
      } else {
        stage = 'save-and-review-narrowed-draft';
        const narrowed = await api(path + '/draft', {method: 'PUT', body: {
          definition: {...definition, steps: [definition.steps[0]]},
          expected_current_version_id: first.version_id, expected_draft_version_id: null,
        }});
        await reviewer.context().close();
        const reopened = await login(owner);
        await reopened.goto(new URL('/cockpit/workflows/' + first.workflow_id, base).href);
        await reopened.getByText(definition.name, {exact: true}).first().waitFor();
        await reopened.screenshot({path: 'evidence/cockpit-narrowed-draft.png', mask: [reopened.locator('input, textarea')]});
        const narrowedPreview = await preview(narrowed.version_id);
        stage = 'publish-without-new-grant';
        report.narrowedActivation = await activate(narrowed.version_id, first.version_id, narrowedPreview, reopened);
        report.currentVersion = (await api(path)).current_version_id;
        assert.equal(report.currentVersion, narrowed.version_id);
        const authorityIds = async () => (await api(authorityPath)).items.map(row => ({
          id: row.id, version: row.workflow_version_id, inheritedFrom: row.inherited_from,
        }));
        report.authoritiesBeforeRun = await authorityIds();
        stage = 'reopen-and-run-narrowed-version';
        const runner = await login(owner);
        report.narrowedRun = await run('narrowed', runner);
        report.authoritiesAfterRun = await authorityIds();
        report.reusedApproval = report.authoritiesAfterRun.some(row => row.id === report.narrowedRun.authority
          && row.inheritedFrom === grant.id);
        if (effects.map(effect => effect.path).join(',') === '/primary,/secondary,/primary'
            && report.narrowedRun.version === narrowed.version_id && report.reusedApproval) {
          report.status = 'passed';
        }
      }
    }
  }
} catch (error) {
  report.error = {stage, name: error.name, message: error.message};
} finally {
  report.receiver = effects;
  await browser?.close();
  if (server.listening) await new Promise(resolve => server.close(resolve));
  writeFileSync('evidence/result.json', JSON.stringify(report, null, 2) + '\n');
}
if (report.status !== 'passed') process.exitCode = 1;
