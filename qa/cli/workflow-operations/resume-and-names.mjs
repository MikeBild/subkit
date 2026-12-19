import { runUnicodeDefaultDownload } from './boundaries.mjs';
import { runPairedDocuments } from './documents.mjs';
import assert from 'node:assert/strict';
import { createServer, request } from 'node:http';

export async function runContinuity({ admin, base, calls, check, cli, digest, executionId,
  http, outbound, readback, releaseHold, root, transform, until, workflow }) {
  await check('cli-reopen-observation-after-disconnected-workflow-follow',
    'Losing the original CLI stream cannot cancel the execution. A new tail process can read its terminal event.',
    async (row, observed) => {
      let live;
      const relay = createServer((incoming, downstream) => {
        const upstream = request(base + incoming.url, {
          method: incoming.method, headers: incoming.headers,
        }, response => {
          downstream.writeHead(response.statusCode, response.headers);
          if (incoming.url.endsWith('/stream')) {
            live = downstream;
            downstream.flushHeaders();
          }
          response.pipe(downstream);
        });
        upstream.on('error', () => downstream.destroy());
        downstream.on('close', () => upstream.destroy());
        incoming.pipe(upstream);
      });
      await new Promise(resolve => relay.listen(0, '127.0.0.1', resolve));
      let original;
      try {
        const id = await workflow(row, 'dispatch-follow-reconnect', [
          transform('first', 'started'), outbound('wait-for-transport-drop', '/hold'),
          transform('finish', 'completed-once'),
        ]);
        const relayBase = 'http://127.0.0.1:' + relay.address().port;
        original = cli(row, ['workflows', 'run', id, '--follow'], admin, relayBase);
        await until(() => live && calls.some(call => call.path === '/hold'), Boolean);
        const active = (await http(row, root + '?limit=50')).items.find(item => item.workflow_id === id);
        observed.active = { id: active?.id, status: active?.status };
        assert.equal(active?.status, 'running');
        live.destroy();
        const interrupted = await original;
        observed.initialExit = interrupted.exit;
        observed.initialSawTerminal = interrupted.stdout.includes('execution.succeeded');
        releaseHold();
        const final = await until(() => http(row, root + '/' + active.id), run => run.status === 'succeeded');
        const tail = await cli(row, ['executions', 'tail', active.id]);
        observed.final = { id: final.id, status: final.status };
        observed.resumedExit = tail.exit;
        observed.tailEvents = tail.stdout.trim().split('\n').filter(Boolean).map(line => JSON.parse(line).type);
        observed.savedExecutions = (await http(row, root + '?limit=50')).items.filter(item => item.workflow_id === id).length;
        assert.notEqual(interrupted.exit, 0);
        assert.equal(observed.initialSawTerminal, false);
        assert.equal(tail.exit, 0);
        assert.equal(observed.tailEvents.filter(type => type === 'execution.succeeded').length, 1);
        assert.equal(observed.savedExecutions, 1);
      } finally {
        releaseHold();
        relay.closeAllConnections();
        relay.close();
        await original;
      }
    });

  await runUnicodeDefaultDownload({ check, cli, digest, readback });

  await runPairedDocuments({ calls, check, cli, digest, executionId, http, outbound, root, workflow });
}
