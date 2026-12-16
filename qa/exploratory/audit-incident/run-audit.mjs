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
