import {readFileSync} from 'node:fs';
import assert from 'node:assert/strict';

export async function openRunAudit(page,base,runId){
  const timeout=8000;
  const toggle=page.getByTestId('run-detail-technical-toggle').filter({visible:true});
  await toggle.waitFor({timeout});
  if(await toggle.getAttribute('aria-expanded')==='false') await toggle.click({timeout});
  assert.equal(await toggle.getAttribute('aria-expanded'),'true');
  const link=page.getByTestId('run-detail-audit').filter({visible:true});
  await link.waitFor({timeout});
  const check=url=>{
    assert.equal(url.origin,new URL(base).origin);
    assert.equal(url.pathname,'/cockpit/audit');
    assert.deepEqual(url.searchParams.getAll('resource_id'),[runId]);
  };
  check(new URL(await link.getAttribute('href'),page.url()));
  await link.click({timeout});
  await page.waitForURL(url=>url.pathname.endsWith('/audit'),{timeout});
  const destination=new URL(page.url());
  check(destination);
  return destination;
}

function germanActor(workflow,actor){
  const catalog=readFileSync(new URL('../../../apps/cockpit/src/lib/i18n/audit.ts',import.meta.url),'utf8').split('export const auditDe:')[1];
  const quoted=catalog.match(/"audit\.run\.quoted": "([^"]+)"/)[1].replace('{name}',()=>workflow);
  return catalog.match(/"audit\.run\.startedBy": "([^"]+)"/)[1].replace('{workflow}',()=>quoted).replace('{who}',()=>actor);
}

export async function verifyAuditEvent(event, expected, mark, timeout = 10000) {
  const {eventId,runId,actorId,actor,workflow}=expected;
  const technical=event.getByTestId('audit-detail-technical');
  const field=(root,label)=>root.locator('dt').filter({hasText:label}).locator('xpath=following-sibling::dd[1]');
  mark('technical-identities');
  for(const [label,value] of [[/^(Event ID|Ereignis-ID):\s*$/,eventId],[/^Run:\s*$/,runId],[/^(Actor ID|Akteur-ID):\s*$/,actorId]]){
    const row=field(technical,label);
    await row.waitFor({state:'visible',timeout});
    assert.equal((await row.innerText()).trim(),value);
  }
  mark('actor-fact');
  const facts=event.getByTestId('audit-detail-facts');
  const panel=event.locator('details').filter({has:event.page().getByTestId('audit-detail-facts')});
  if(await panel.getAttribute('open',{timeout})===null) await panel.locator(':scope > summary').click({timeout});
  const who=field(facts,/^(Who|Wer)$/);
  await who.waitFor({state:'visible',timeout});

  await who.filter({hasText:actor}).waitFor({state:'visible',timeout});
  const value=(await who.innerText()).trim();
  assert.ok(value===actor || value===`Workflow “${workflow}” · started by ${actor}` || value===germanActor(workflow,actor));
}
