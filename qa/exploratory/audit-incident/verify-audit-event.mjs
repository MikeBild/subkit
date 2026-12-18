import {readFileSync} from 'node:fs';
import {chromium} from 'playwright';
import {verifyAuditEvent} from './run-audit.mjs';
import assert from 'node:assert/strict';
const browser=await chromium.launch();
const expected={eventId:'selected',runId:'failed',actorId:'creator',actor:'Operator',workflow:'Incident'};
try{
  for(const variant of ['closed','open','de','event','run','actor','other','missing']){
    const page=await browser.newPage();
    const de=variant==='de';
    const catalog=readFileSync(new URL('../../../apps/cockpit/src/lib/i18n/audit.ts',import.meta.url),'utf8')
      .split('export const auditDe:')[1];
    const quoted=catalog.match(/"audit\.run\.quoted": "([^"]+)"/)[1].replace('{name}','Incident');
    const value=de?catalog.match(/"audit\.run\.startedBy": "([^"]+)"/)[1]
      .replace('{workflow}',quoted).replace('{who}','Operator'):'Workflow “Incident” · started by Operator';
    const pair=(key,val)=>`<div><dt>${key}</dt><dd>${val}</dd></div>`;
    await page.setContent(`<div data-testid="audit-detail-facts">${pair('Who','Operator')}</div>
      <article><dl data-testid="audit-detail-technical">
      ${pair(de?'Ereignis-ID: ':'Event ID: ',variant==='event'?'another':'selected')}
      ${pair('Run: ',variant==='run'?'another':'failed')}
      ${pair(de?'Akteur-ID: ':'Actor ID: ',variant==='actor'?'another':'creator')}
      </dl><details ${variant==='open'?'open':''}><summary>All</summary>
      <dl data-testid="audit-detail-facts">${variant==='missing'?'':pair(de?'Wer':'Who',variant==='other'?value+' II':value)}</dl></details></article>`);
    const result=verifyAuditEvent(page.locator('article'),expected,()=>{},1000);
    if(['closed','open','de'].includes(variant))await result;
    else await assert.rejects(result,variant==='missing'?{name:'TimeoutError'}:{code:'ERR_ASSERTION'});
    console.log('ok',variant);
    await page.close();
  }
}finally{await browser.close()}
