import {chromium} from 'playwright';
import {openRunAudit} from './run-audit.mjs';
import assert from 'node:assert/strict';
const b=await chromium.launch();
try {
for(const [expanded,id,redirect] of [[false,'target',false],[true,'target',false],[false,'wrong',false],[false,'target',true]]){
 const p=await b.newPage();
 const base='https://example.test';
 await p.route('**/*',route=>route.fulfill({contentType:'text/html',body:`<button data-testid="run-detail-technical-toggle" aria-expanded="${expanded}" onclick="this.setAttribute('aria-expanded','true'); document.querySelector('a').hidden=false">Details</button><a data-testid="run-detail-audit" ${expanded?'':'hidden'} href="/cockpit/audit?resource_id=${id}" ${redirect?'onclick="event.preventDefault();history.pushState({},1,\'/cockpit/audit?resource_id=other\')"':''}>Audit</a>`}));
 await p.goto(base+'/cockpit/runs/target');
 const result=openRunAudit(p,base,'target');
 if(id==='wrong'||redirect)await assert.rejects(result,{code:'ERR_ASSERTION'});
 else assert.equal((await result).searchParams.get('resource_id'),'target');
 console.log('ok',expanded,id,redirect);
 await p.close();
}
}finally{await b.close()}
