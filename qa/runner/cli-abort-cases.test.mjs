import { expect, test } from 'bun:test';
const moduleUrl = new URL('../cli/workflow-operations/abort.mjs', import.meta.url);
async function exercise(kind, fault) {
  const { abortCase, runRunningAbort, runTerminalAbort } = await import(moduleUrl.href);
  let stopped = false;
  const cases = [];
  const before = {status:'succeeded', result_markdown:'### Final dispatch\n\nReceipt accepted.', finished_at:'2026-01-01'};
  const ports = {
    check: async (id, expected, run) => {
      cases.push(await abortCase(id, expected, run, String));
    },
    workflow: async () => 'workflow', transform: () => ({}), outbound: () => ({}),
    executionId: () => 'run', root:'/v1/executions',
    calls: [{path:'/hold'}, ...(fault === 'dispatch' ? [{path:'/after-hold'}] : [])],
    releaseHold: () => {},
    until: async (read, accept) => {const value = await read(); if (!accept(value)) throw Error('did not settle'); return value;},
    cli: async (_row, args) => {if(args[1] === 'abort') stopped = true; return {exit:stopped && fault === 'launch' ? 'ENOENT' : kind === 'terminal' && stopped && fault !== 'false-confirmation' && fault !== 'successful-abort' ? 1 : 0,stdout:fault === 'false-confirmation' ? 'aborted\n' : fault === 'mixed-confirmation' ? 'abort requested - execution run is being aborted\n' : '',stderr:fault === 'launch' ? 'ENOENT' : 'execution run already succeeded (finished 2026-01-01) - nothing to abort'};},
    http: async (_row, path) => {
      if (path.includes('?')) return {items:[{id:'run',workflow_id:'workflow',status:'running'}]};
      if (path.endsWith('/steps')) return {items:[{step_key:'completed-first',status:stopped && fault === 'checkpoint' ? 'aborted' : 'succeeded',output_preview:{checkpoint: stopped && fault === 'changed-checkpoint' ? 'lost' : 'readied'}}, {step_key:'held-request',status:stopped ? (fault === 'held-succeeded' ? 'succeeded' : 'aborted') : 'running'}]};
      if (kind === 'running') return {status:'aborted'};
      return stopped && fault === 'output' ? {...before,result_markdown:null} : before;
    },
  };
  await (kind === 'running' ? runRunningAbort : runTerminalAbort)(ports);
  return cases[0];
}
for (const kind of ['running','terminal']) test(`abort ${kind}: independent readback passes`, async () => {
  expect((await exercise(kind)).status).toBe('passed');
});
for (const [kind,fault] of [['running','changed-checkpoint'],['running','held-succeeded'],['terminal','launch'],['terminal','mixed-confirmation'],['running','checkpoint'],['running','dispatch'],['terminal','output'],['terminal','false-confirmation'],['terminal','successful-abort']]) {
  test(`abort ${kind}: detects ${fault}`, async () => {
    const result = await exercise(kind,fault);
    expect(result.status).toBe('failed'); expect(result.actual).toBeTruthy();
  });
}

test('AC-1/AC-2: receipt preserves assertion failure as a product verdict', async () => {
  const { abortCase } = await import(moduleUrl.href);
  const row = await abortCase('case', 'retain result', async () => {
    const assert = await import('node:assert/strict');
    assert.equal('lost', 'retained');
  }, String);
  expect(row.status).toBe('failed');
  expect(row.expected).toBe('retain result');
  expect(row.actual).toContain('lost');
});
test('environment errors write blocked rather than product failure', async () => {
  const { abortCase } = await import(moduleUrl.href);
  const row = await abortCase('case', 'retain result', async () => { throw Error('connection refused'); }, String);
  expect(row.status).toBe('blocked');
});
