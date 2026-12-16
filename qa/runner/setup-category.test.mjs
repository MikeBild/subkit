import { expect, test } from 'bun:test';
import catalog from '../journeys/catalog.json';
import { selectedCases } from './core/plan.ts';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
const ids = ['cli-bootstrap-reject-wrong-token-and-retry', 'cli-category-rename-needs-write-for-affected-intake'];
const moduleUrl = new URL('../cli/setup-category/cases.mjs', import.meta.url);

test('AC-3: nightly and individual plans reach both cases', () => {
  expect(selectedCases(catalog, 'cli-setup-category', {kind:'main'})).toEqual(ids);
  for (const id of ids) expect(selectedCases(catalog, 'cli-setup-category', {kind:'main'}, [id])).toEqual([id]);
});

test('AC-3: absent Docker writes blocked receipts and exits 77', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'qa12-'));
  try {
    await writeFile(join(dir, 'docker'), '#!/bin/sh\nexit 1\n', {mode:0o700});
    const child = Bun.spawn(['bash','qa/cli/setup-category/run.sh',join(dir,'out')], {env:{...process.env,PATH:`${dir}:${process.env.PATH}`},stdout:'pipe',stderr:'pipe'});
    expect(await child.exited).toBe(77);
    const receipt = JSON.parse(await readFile(join(dir,'out/spec-results.json'),'utf8'));
    expect(receipt.cases.map(row => [row.id,row.status])).toEqual(ids.map(id => [id,'blocked']));
    expect(JSON.parse(await readFile(join(dir,'out/teardown.json'),'utf8')).database_started).toBe(false);
  } finally { await rm(dir,{recursive:true,force:true}); }
});

async function bootstrap(fault) {
  const { bootstrapCase, verdict } = await import(moduleUrl.href);
  let attempts = 0;
  return verdict(ids[0], 'Reject wrong token then establish sole intended admin', async row => bootstrapCase({
    setup: async () => { attempts++; return {exit:attempts === 1 ? 2 : 0,stderr:'invalid_token'}; },
    profileExists: () => attempts === 1 && ['profile','malformed-profile'].includes(fault),
    profile: () => { if (attempts === 1 && fault === 'malformed-profile') throw SyntaxError('invalid profile'); return attempts === 1 ? (fault === 'profile' ? {api_key:'key'} : null) : {api_key:'key'}; },
    http: async (_row,path) => path.endsWith('/status') ? {pending:attempts < 2 && fault !== 'pending',completed:attempts === 2} : {items:[{email:'lifecycle@example.test',role:'admin'},...(fault === 'extra-admin' ? [{email:'other@example.test',role:'admin'}] : [])]},
  },row));
}
for (const fault of [undefined,'profile','malformed-profile','pending','extra-admin']) test(`AC-1: bootstrap ${fault ?? 'recovery'}`, async () => {
  expect((await bootstrap(fault)).status).toBe(fault ? 'failed' : 'passed');
});

async function category(fault) {
  const { categoryCase, verdict } = await import(moduleUrl.href);
  let renamed = false;
  return verdict(ids[1], 'Preserve protected intake', row => categoryCase({
    userId:'user',
    cli: async (_row,args) => { if(args[2] === 'work-only') {renamed=true; return {exit:0,stderr:''};} return {exit:1,stderr:fault === 'generic-error' ? 'unknown command' : 'permission_denied:intake:write'}; },
    http: async (_row,path,_expected,body) => {
      if(path.endsWith('/api-keys')) return {plaintext_key:'scoped'};
      if(path.endsWith('/drafts')) return {workflow_id:body.category};
      if(body) return {id:'intake'};
      if(path === '/v1/categories') return {categories:[{category:'contains-intake',counts:{workflow:1,intake:1}}]};
      if(path.endsWith('/work-only')) return {category:renamed && fault !== 'control' ? 'work-renamed' : 'work-only'};
      if(path.endsWith('/intake')) return {category:fault === 'intake-moved' ? 'unauthorized-rename' : 'contains-intake'};
      return {category:fault === 'workflow-moved' ? 'unauthorized-rename' : 'contains-intake'};
    },
  },row));
}
for (const fault of [undefined,'generic-error','control','intake-moved','workflow-moved']) test(`AC-2: category ${fault ?? 'protection'}`, async () => {
  expect((await category(fault)).status).toBe(fault ? 'failed' : 'passed');
});

test('receipt retains failure details and distinguishes infrastructure errors', async () => {
  const { verdict } = await import(moduleUrl.href);
  const assert = await import('node:assert/strict');
  const failed = await verdict('id','expected',async () => assert.equal('lost','retained'));
  expect(failed.status).toBe('failed'); expect(failed.actual).toContain('lost');
  const blocked = await verdict('id','expected',async () => {throw Error('connection refused');});
  expect(blocked.status).toBe('blocked');
});
