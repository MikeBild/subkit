import { openSignIn, truncationNotice } from './reader.mjs';
import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { writeEngineRequestProof } from '../engine-request-proof.mjs';
import { setTimeout as delay } from 'node:timers/promises';
const playwright = await import(process.env.QA_PLAYWRIGHT_MODULE || 'playwright');
const chromium = playwright.chromium ?? playwright.default?.chromium;
assert.ok(chromium, 'Playwright module must export Chromium');

const { QA_BASE: base, QA_RUNTIME: runtime, SUBKIT_BOOTSTRAP_KEY: token } = process.env;
assert.equal(new URL(base).hostname, '127.0.0.1');
const evidence = runtime + '/evidence';
const marker = randomUUID().slice(0, 8);
const releaseTag = process.env.QA_RELEASE_TAG;
assert.match(releaseTag ?? '', /^v[0-9]+(?:\.[0-9]+){1,3}(?:[-+][0-9A-Za-z.-]+)?$/);
const report = { release: releaseTag, marker, goals: [] };
const executionTraces = new Map();
let admin, browser;
const save = () => writeFileSync(evidence + '/published-results.json', JSON.stringify(report, null, 2) + '\n');

async function api(path, expected, { key = admin, body } = {}) {
  const response = await fetch(base + path, { method: body ? 'POST' : 'GET', redirect: 'error',
    headers: { ...(key && { authorization: 'Bearer ' + key }), ...(body && { 'content-type': 'application/json' }) },
    body: body && JSON.stringify(body), signal: AbortSignal.timeout(20000) });
  const result = await response.json();
  if (path === '/v1/executions' && result.execution_id) {
    executionTraces.set(result.execution_id, response.headers.get('x-trace-id'));
  }
  assert.equal(response.status, expected, path + ' ' + (result.code ?? ''));
  return result;
}
async function keyFor(id, name) {
  return (await api('/v1/identity/api-keys', 201, { body: {
    owner_kind: 'user', owner_id: id, name, expires_at: new Date(Date.now() + 1800000).toISOString(),
  }})).plaintext_key;
}
async function signIn(key, observation) {
  const page = await browser.newPage({ locale: 'en-US', viewport: { width: 1280, height: 960 } });
  await openSignIn(page, base, observation);
  observation.phase = 'fill';
  const field = page.locator('input[name=api_key]').filter({ visible: true }).first();
  await field.fill(key);
  observation.phase = 'submit';
  await field.locator('xpath=ancestor::form').locator('button[type=submit]').click();
  await page.waitForURL(/\/cockpit(?:[/?#]|$)/);
  observation.phase = 'setup';
  const skip = page.getByTestId('setup-skip');
  if (await skip.waitFor({ timeout: 2500 }).then(() => true, () => false)) await skip.click();
  observation.phase = 'signed-in';
  return page;
}

const md = { type: 'string', contentMediaType: 'text/markdown' };
const handoff = '# Dispatch handoff ' + marker + '\n\n- Record R-21 moved to review.\n- The next operator starts at 09:30.';
const primary = '# Operator routing card ' + marker + '\n\nRoute staged units to Bay 4.';
const secondary = '# Internal inventory memo ' + marker + '\n\nLeave staging status unchanged.';
const longHeading = 'Daily Zürich reconciliation ' + marker;
const longStart = '# ' + longHeading + '\n\nOpening balance verified.\n\n';
const longLine = '- Zürich: 24 entrées contrôlées pour la clôture.\n';
const longText = longStart + longLine.repeat(1600) + '\nFinal closeout marker ' + marker;
const workflowGoals = [
  { id: 'declared-transformed-handoff', heading: 'Dispatch handoff ' + marker, expected: handoff,
    raw: { note: handoff }, properties: { summary: md }, transform: '{"summary": $scope.prepare.data.note}' },
  { id: 'declared-summary-precedence', heading: 'Operator routing card ' + marker, expected: primary,
    raw: { routing: primary, inventory: secondary }, properties: { routing: md, inventory: md },
    transform: '$scope.prepare.data', alternate: secondary },
  { id: 'long-localized-daily-report', heading: longHeading, expected: longText,
    raw: { daily: longText }, properties: { daily: md }, transform: '$scope.prepare.data', long: true },
];

const sourceLinkMode = process.env.QA_PUBLISHED_RESULT_SOURCE_LINK === '1';
const sourceLabel = 'Open dispatch source ' + marker;
const sourcePath = '/dispatch/' + marker;
const fakeCredential = 'fixture-access-' + marker;
const sourceVisits = [];
const sourceServer = sourceLinkMode ? createServer((request, response) => {
  const url = new URL(request.url, sourceOrigin);
  const visit = {
    path: url.pathname,
    page: url.searchParams.get('page'),
    credentialAbsent: !url.href.includes(fakeCredential),
  };
  sourceVisits.push(visit);
  if (visit.path !== sourcePath || visit.page !== '2' || !visit.credentialAbsent) {
    response.writeHead(404).end();
    return;
  }
  response.writeHead(200, { 'content-type': 'text/plain' }).end('Dispatch source page 2: ' + marker);
}) : null;
if (sourceServer) await new Promise(resolve => sourceServer.listen(0, '127.0.0.1', resolve));
const sourceOrigin = sourceServer ? 'http://127.0.0.1:' + sourceServer.address().port : '';
const sourceMarkdown = '# Dispatch sources ' + marker + '\n\n[' + sourceLabel + '](' +
  sourceOrigin + sourcePath + '?access_token=' + fakeCredential + '&page=2)';
const sourceGoal = {
  id: 'report-reader-follow-redacted-source-link',
  heading: 'Dispatch sources ' + marker,
  raw: { summary: sourceMarkdown },
  properties: { summary: md },
  transform: '$scope.prepare.data',
};

const failedRetryMode = process.env.QA_PUBLISHED_RESULT_FAILED_RETRY === '1';
const failedRetryHeading = 'Dispatch balance ' + marker;
const failedRetryMarkdown = '# ' + failedRetryHeading + '\n\nBalance verified for release.';
const failedRetryGoal = {
  id: 'result-reader-failed-retry-keeps-only-prior-success-report',
  heading: failedRetryHeading,
  expected: failedRetryMarkdown,
  raw: { summary: failedRetryMarkdown },
  properties: { summary: md },
  transform: '$scope.prepare.data',
};

try {
  const boot = await api('/v1/bootstrap/complete', 200, { key: null, body: { token,
    admin_email: 'qa-result-author@example.test', tenant_name: 'Synthetic shift handoffs',
    llm_provider: 'mock', llm_api_key: 'mock' } });
  admin = boot.api_key;
  const user = await api('/v1/identity/users', 201, { body: {
    email: 'qa-result-reader@example.test', display_name: 'Shift reader', role: 'member', invite: {},
  } });
  await api('/v1/identity/invites/redeem', 200, { key: null, body: { token: user.invite.plaintext_token } });
  assert.notEqual(user.id, boot.user_id);
  const authorKey = await keyFor(boot.user_id, 'Synthetic shift author');
  const readerKey = await keyFor(user.id, 'Synthetic shift reader');
  browser = await chromium.launch({ executablePath: process.env.CHROMIUM_BIN ?? '/usr/bin/chromium' });
  report.chromium = browser.version();
  report.authorSignIn = {};
  const author = await signIn(authorKey, report.authorSignIn);
  const selectedGoals = sourceLinkMode ? [sourceGoal] : failedRetryMode ? [failedRetryGoal] : workflowGoals;
  for (const goal of selectedGoals) {
    const item = { id: goal.id, status: 'inconclusive' };
    report.goals.push(item);
    let reader;
    try {
      item.stage = 'author saved draft and reviewed exact version';
      const { workflow_id: wid, version_id: version } = await api('/v1/workflows/drafts', 201, { key: authorKey, body: {
        definition: { name: goal.heading, slug: goal.id, input_schema: { type: 'object' },
          output_schema: { type: 'object', properties: goal.properties },
          steps: [{ id: 'prepare', kind: 'transform', language: 'javascript',
            expression: 'return ' + (goal.long
              ? '{ daily: ' + JSON.stringify(longStart) + ' + ' + JSON.stringify(longLine) + '.repeat(1600) + ' + JSON.stringify('\nFinal closeout marker ' + marker) + ' }'
              : JSON.stringify(goal.raw)) + ';' }, ...(failedRetryMode ? [{
                id: 'validate', kind: 'transform', language: 'javascript',
                expression: 'if (input.input.reject) throw new Error("Synthetic balance rejected"); return {valid: true};',
              }] : [])],
          output_transform: goal.transform },
      } });
      const path = '/v1/workflows/' + wid;
      const preview = await api(path + '/versions/' + version + '/authority-preview?environment=dev', 200, {key: authorKey});
      const approval = await author.evaluate(async ({ path, version, digest }) => {
        const session = await (await fetch('/v1/cockpit/bootstrap')).json();
        const response = await fetch(path + '/activate-draft', { method: 'POST',
          headers: { 'content-type': 'application/json', 'x-subkit-csrf': session.csrf_token },
          body: JSON.stringify({ workflow_version_id: version, expected_current_version_id: null,
            expected_manifest_digest: digest, execution_environment: 'dev' }) });
        return { http: response.status, code: (await response.json()).code };
      }, { path, version, digest: preview.digest });
      item.approval = approval;
      assert.equal(approval.http, 200);
      assert.equal((await api(path, 200, { key: authorKey })).current_version_id, version);
      item.stage = 'execute saved workflow';
      const startedAt = Date.now();
      const execution = await api('/v1/executions', 200, { key: authorKey, body: {
        source: 'saved', workflow_id: wid, input: {}, idempotency_key: marker + '-' + goal.id,
      } });
      const id = execution.execution_id;
      assert.ok(id);
      item.executionId = id;
      item.stage = 'second identity HTTP readback';
      const endpoint = '/v1/executions/' + id;
      let row;
      for (let attempt = 0; attempt < 45; attempt++) {
        row = await api(endpoint, 200, { key: readerKey });
        if (!['queued', 'pending', 'running'].includes(row.status)) break;
        await delay(350);
      }
      item.executionStatus = row.status;
      item.expectedBytes = Buffer.byteLength(goal.expected ?? sourceMarkdown);
      const text = row.result_markdown;
      item.truncated = row.result_markdown_truncated;
      item.alternatePublished = Boolean(goal.alternate && text === goal.alternate);
      assert.equal(row.status, 'succeeded');
      assert.equal(row.workflow_version_id, version);
      assert.equal(typeof text, 'string');
      item.publishedBytes = Buffer.byteLength(text);
      item.publishedCharacters = text.length;
      item.isExactPrefix = (goal.expected ?? sourceMarkdown).startsWith(text);
      item.publishedSha256 = createHash('sha256').update(text).digest('hex');
      if (sourceLinkMode) {
        item.expected = 'The stored report masks the URL credential and its source link retains the document path and page.';
        item.persistedWithoutCredential = !text.includes(fakeCredential);
        item.persistedMarkdown = text.replaceAll(fakeCredential, '[synthetic credential removed from evidence]');
      } else if (goal.long) {
        writeFileSync(evidence + '/daily-result.md', text);
      } else {
        item.expectedMarkdown = goal.expected;
        item.publishedMarkdown = text;
      }
      item.stage = 'second identity reopens Cockpit run';
      item.readerSignIn = {};
      reader = await signIn(readerKey, item.readerSignIn);
      await reader.goto(base + '/cockpit/runs/' + id);
      item.readerHeadingVisible = await reader.getByRole('heading', { name: goal.heading, exact: true })
        .first().waitFor({ timeout: 10000 }).then(() => true, () => false);
      item.readerTruncationNotice = await truncationNotice(reader);
      await reader.screenshot({ path: evidence + '/' + goal.id + '.png' });
      item.stage = 'compare documented output';
      if (sourceLinkMode) {
        const link = reader.getByRole('link', { name: sourceLabel, exact: true });
        const href = await link.count() === 1 ? await link.getAttribute('href') : null;
        const url = href ? new URL(href, base) : null;
        item.renderedSource = url && {
          intendedOrigin: url.origin === sourceOrigin,
          path: url.pathname,
          page: url.searchParams.get('page'),
          credentialAbsent: !url.href.includes(fakeCredential),
        };
        assert.ok(item.readerHeadingVisible);
        assert.ok(item.persistedWithoutCredential);
        assert.deepEqual(item.renderedSource, {
          intendedOrigin: true, path: sourcePath, page: '2', credentialAbsent: true,
        });
        const runPageBeforeClick = reader.url();
        const [clickedResponse] = await Promise.all([
          reader.context().waitForEvent('response', {
            predicate: response => response.url() === url.href,
            timeout: 4000,
          }).catch(error => {
            if (error.name !== 'TimeoutError') throw error;
            return null;
          }),
          link.click(),
        ]);
        item.sourceClickHttp = clickedResponse?.status() ?? null;
        item.sourceVisitsAfterClick = [...sourceVisits];
        item.remainedOnRunPageAfterClick = reader.url() === runPageBeforeClick;
        item.openPageCountAfterClick = reader.context().pages().length;
        if (!clickedResponse) {
          await reader.screenshot({ path: evidence + '/' + goal.id + '-after-click.png' });
          const control = await browser.newPage();
          const response = await control.goto(url.href);
          item.directNavigationHttp = response?.status();
          item.directNavigationExactBody = await response?.text() === 'Dispatch source page 2: ' + marker;
          await control.close();
          if (item.sourceVisitsAfterClick.length === 0 && item.directNavigationHttp === 200 &&
              item.directNavigationExactBody) item.status = 'failed';
          assert.ok(clickedResponse, 'Click did not navigate to the reachable document');
        }
        assert.equal(clickedResponse.status(), 200);
        assert.equal(await clickedResponse.text(), 'Dispatch source page 2: ' + marker);
        item.sourceReceiver = sourceVisits.find(visit => visit.path === sourcePath);
        assert.deepEqual(item.sourceReceiver, { path: sourcePath, page: '2', credentialAbsent: true });
      } else if (failedRetryMode) {
        assert.equal(text, failedRetryMarkdown);
        assert.ok(item.readerHeadingVisible);
        const retry = await api('/v1/executions', 200, { key: authorKey, body: {
          source: 'saved', workflow_id: wid, input: { reject: true },
          idempotency_key: marker + '-rejected',
        } });
        assert.ok(retry.execution_id && retry.execution_id !== id);
        const retryPath = '/v1/executions/' + retry.execution_id;
        const retryDetail = await api(retryPath, 200, { key: readerKey });
        const retrySteps = (await api(retryPath + '/steps', 200, { key: readerKey })).items
          .map(step => ({ key: step.step_key, status: step.status, code: step.error?.code ?? null }));
        assert.equal(retryDetail.status, 'failed');
        assert.equal(retryDetail.workflow_version_id, version);
        assert.deepEqual(retrySteps.map(step => step.status), ['succeeded', 'failed']);
        assert.equal(retrySteps[1].code, 'transform_error');
        await reader.goto(base + '/cockpit/runs/' + retry.execution_id);
        const failedCard = reader.getByTestId('run-detail-result');
        await failedCard.waitFor();
        const failedShowsReport = await failedCard.getByText(failedRetryHeading, { exact: true }).isVisible();
        await reader.screenshot({ path: evidence + '/failed-retry-result.png' });
        const prior = await api(endpoint, 200, { key: readerKey });
        await reader.goto(base + '/cockpit/runs/' + id);
        await reader.getByRole('heading', { name: failedRetryHeading, exact: true }).waitFor();
        assert.ok(executionTraces.get(id) && executionTraces.get(retry.execution_id));
        writeEngineRequestProof(evidence, startedAt, [
          {method: 'POST', path: '/v1/executions', status: 200, execution: id, traceId: executionTraces.get(id)},
          {method: 'POST', path: '/v1/executions', status: 200, execution: retry.execution_id,
            traceId: executionTraces.get(retry.execution_id)},
          {method: 'GET', path: endpoint, status: 200, execution: id, count: 2},
          {method: 'GET', path: retryPath, status: 200, execution: retry.execution_id},
          {method: 'GET', path: retryPath + '/steps', status: 200, execution: retry.execution_id},
        ]);
        item.retry = { id: retry.execution_id, status: retryDetail.status, steps: retrySteps,
          persistedMarkdown: retryDetail.result_markdown, failedShowsReport,
          priorStillExact: prior.result_markdown === failedRetryMarkdown };
        if (retryDetail.result_markdown !== null || failedShowsReport || !item.retry.priorStillExact) {
          item.status = 'failed';
          throw new Error('Published report readback differed after the failed retry');
        }
      } else if (goal.long) {
        assert.ok(item.isExactPrefix && item.readerHeadingVisible && item.readerTruncationNotice && item.truncated);
        if (item.publishedBytes > 65536) {
          item.status = 'failed';
          throw new Error('published Markdown exceeds documented 64 KiB UTF-8 cap');
        }
      } else {
        assert.equal(text, goal.expected);
        assert.ok(item.readerHeadingVisible);
        assert.equal(item.truncated, false);
      }
      item.status = 'passed';
    } catch (error) {
      item.error = error.message.split('\n')[0];
      process.exitCode = 1;
    } finally {
      await reader?.context().close();
      save();
    }
  }
  const schema = await api('/openapi.json', 200, { key: null });
  const runSchema = schema.paths['/v1/executions/{id}'].get.responses['200'];
  writeFileSync(evidence + '/execution-contract.json', JSON.stringify(runSchema, null, 2) + '\n');
} catch (error) {
  report.blocker = error.message.split('\n')[0];
  process.exitCode = 1;
} finally {
  await browser?.close();
  if (sourceServer) await new Promise(resolve => sourceServer.close(resolve));
  save();
}
