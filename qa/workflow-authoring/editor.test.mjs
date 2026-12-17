import assert from 'node:assert/strict';
import {test} from 'node:test';
import {openBuilder} from './editor.mjs';

const origin='https://example.test';
const path=origin+'/cockpit/workflows/a';
function fixture({url=path,full=false,expanded=false,redirect=path}={}) {
  const clicks=[];
  const page={
    url:()=>url,
    waitForURL:async predicate=>assert.ok(predicate(new URL(url))),
    getByTestId(name) {
      return {
        filter:()=>page.getByTestId(name),first(){return this;},
        or(){return {first:()=>({waitFor:async()=>{}})};},
        async isVisible(){return full;},
        async waitFor(){assert.ok(full); if(name==='workflow-flow-trigger') assert.ok(expanded);},
        async getAttribute(key){assert.equal(key,'aria-expanded');return String(expanded);},
        async click(){
          clicks.push(name);
          if(name==='workflow-edit'){url=redirect+'?edit=1';full=true;}
          if(name==='workflow-section-build-toggle') expanded=!expanded;
        },
      };
    },
  };
  return {page,clicks};
}
test('wizard overview opens the builder directly',async()=>{
  const {page,clicks}=fixture({url:path+'?tab=overview',full:true});
  await openBuilder(page,origin,'a');
  assert.deepEqual(clicks,['workflow-section-build-toggle']);
});
test('a summary requires form navigation without collapsing an open section',async()=>{
  const {page,clicks}=fixture({expanded:true});
  await openBuilder(page,origin,'a');
  assert.deepEqual(clicks,['workflow-edit']);
});
test('reject other identities before and after navigation',async()=>{
  for(const other of [path+'b',path.replace('example.test','other.example.test')]){
    await assert.rejects(openBuilder(fixture({url:other}).page,origin,'a'));
    await assert.rejects(openBuilder(fixture({redirect:other}).page,origin,'a'));
  }
});
