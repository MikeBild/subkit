import { test, expect } from 'bun:test';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { receipt } from '../http-recovery/receipt.mjs';
const ids = ['api-caller-keeps-active-turn-after-second-key-conflict', 'api-caller-replays-accepted-execution-after-lost-response-and-engine-crash'];
for (const [index, id] of ids.entries()) {
  test(`AC-${index + 1}: preserve observed failure and reject missing evidence`, () => {
    const row = {id, status:'failed', expected:'one execution', actual:{executions:2}};
    expect(receipt(id, {journeys:[row], missing:[]}).cases).toEqual([row]);
    expect(receipt(id, null).cases[0].status).not.toBe('passed');
    expect(receipt(id, {journeys:[{...row,status:'passed'}], missing:['trace']}).cases[0].status).not.toBe('passed');
    expect(receipt(id, {journeys:[{...row,status:'passed'}], missing:[]}).cases[0].status).toBe('passed');
    expect(receipt(id, null, 'AssertionError: expected 409, received 500').cases[0]).toMatchObject({status:'failed', actual:expect.stringContaining('500')});
  });
  test(`AC-3: ${id} is runnable and missing Docker writes blocked`, async () => {
    const catalog = JSON.parse(readFileSync('qa/journeys/catalog.json','utf8'));
    const journey = catalog.journeys.find(row => row.id === id);
    expect(journey.status).toBe('automated');
    const suite = catalog.suites[journey.suite];
    expect(suite.cases).toEqual([id]);
    const dir = mkdtempSync('/tmp/http-recovery-');
    try {
      writeFileSync(dir+'/spec-results.json', JSON.stringify({cases:[{id,status:'passed'}]}));
      const child = Bun.spawn([...suite.command, dir], {env:{...process.env, QA_RECOVERY_DOCKER:'/missing/docker'},stdout:'pipe',stderr:'pipe'});
      expect(await child.exited).toBe(77);
      expect(JSON.parse(readFileSync(dir+'/spec-results.json','utf8')).cases).toEqual([{id,status:'blocked',reason:expect.stringContaining('Docker')}]);
      expect(JSON.parse(readFileSync(dir+'/teardown.json','utf8'))).toEqual({database_started:false});
    } finally { rmSync(dir,{recursive:true,force:true}); }
  });
}

test('AC-1/AC-2: interruption after a nominal pass cannot hide a failed assertion', () => {
  const row = {id:ids[0],status:'passed',expected:'one dispatch',actual:{effects:1}};
  expect(receipt(ids[0], {journeys:[row],missing:[]}, 'AssertionError: uncorrelated HTTP trace').cases[0].status).toBe('failed');
  expect(receipt(ids[0], {journeys:[row]}).cases[0].status).toBe('inconclusive');
  expect(receipt(ids[1], {journeys:[row],missing:[]}).cases[0].status).toBe('inconclusive');
});

test('Edge: unavailable browser blocks before starting the signed fixture', async () => {
  const dir = mkdtempSync('/tmp/http-recovery-browser-');
  try {
    writeFileSync(dir+'/docker', '#!/bin/sh\nexit 0\n', {mode:0o700});
    const child = Bun.spawn(['bash','qa/http-recovery/local.sh','operator-replay-after-crash',dir], {
      env:{...process.env,QA_RECOVERY_DOCKER:dir+'/docker',QA_PLAYWRIGHT_MODULE:dir+'/absent.mjs'},stdout:'pipe',stderr:'pipe',
    });
    expect(await child.exited).toBe(77);
    expect(JSON.parse(readFileSync(dir+'/spec-results.json','utf8')).cases[0]).toMatchObject({status:'blocked',reason:expect.stringContaining('Chromium')});
    expect(JSON.parse(readFileSync(dir+'/teardown.json','utf8'))).toEqual({database_started:false});
  } finally { rmSync(dir,{recursive:true,force:true}); }
});
