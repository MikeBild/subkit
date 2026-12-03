import { readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
const runtime = process.env.QA_RUNTIME;
if (!runtime || !process.env.QA_BASE || !process.env.SUBKIT_BOOTSTRAP_KEY) {
  throw new Error('signed MCP fallback requires QA_RUNTIME, QA_BASE and SUBKIT_BOOTSTRAP_KEY');
}

const smoke = resolve(root, 'qa/smoke.mjs');
const evidence = resolve(runtime, 'evidence');
const receipt = resolve(evidence, 'mcp-signed-executable-fallback.json');
const invoke = (args, env = process.env) => {
  const child = spawnSync(process.execPath, [smoke, ...args], {
    cwd: runtime,
    env,
    encoding: 'utf8',
    timeout: 90_000,
  });
  return {
    args,
    exit_code: child.status ?? 1,
    signal: child.signal ?? null,
    stdout: (child.stdout ?? '').trim().slice(0, 500),
    stderr: (child.stderr ?? '').trim().replaceAll(runtime, '[runtime]').slice(0, 1000),
  };
};

const report = {
  kind: 'supplemental_mcp_functional_proof',
  deployment_gate: 'not_evaluated',
  catalog_credit: false,
  substrate: {
    engine: 'signed released Linux executable',
    database: 'disposable PostgreSQL started by qa/task-budget/run.sh',
    object_storage: 'disposable loopback object store started by qa/task-budget/run.sh',
    engine_deployment: 'native process; no Docker Engine deployment was exercised',
  },
  release: {
    tag: process.env.QA_RELEASE_TAG,
    engine_sha256: process.env.QA_SIGNED_ENGINE_SHA ?? null,
    verification: 'qa/task-budget/run.sh release-verification.json',
  },
  assertions: {
    source: 'qa/smoke.mjs mcp',
    description: 'Standard MCP smoke assertions plus authenticated HTTP identity comparison.',
  },
  children: [],
  status: 'inconclusive',
};

try {
  const bootstrap = invoke(['bootstrap']);
  report.children.push(bootstrap);
  if (bootstrap.exit_code !== 0) throw new Error('standard bootstrap failed');
  const key = readFileSync(resolve(runtime, 'key'), 'utf8').trim();
  if (!key) throw new Error('standard bootstrap produced no API key');
  const mcp = invoke(['mcp'], { ...process.env, SUBKIT_API_KEY: key, QA_MCP_SUPPLEMENT_IDENTITY: '1' });
  report.children.push(mcp);
  if (mcp.exit_code !== 0) throw new Error('standard MCP smoke assertions failed');
  report.observations = JSON.parse(readFileSync(resolve(evidence, 'mcp-identity.json'), 'utf8'));
  report.status = 'passed';
} catch (error) {
  report.status = 'failed';
  report.diagnostic = String(error.message).replaceAll(runtime, '[runtime]');
  process.exitCode = 1;
} finally {
  rmSync(resolve(runtime, 'key'), { force: true });
  writeFileSync(receipt, JSON.stringify(report, null, 2) + '\n', { mode: 0o600 });
}
