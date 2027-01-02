import test from 'node:test';
import assert from 'node:assert/strict';
import {ProductDiscrepancy} from '../../lib/recipe-approval.mjs';
import {transitionIssue} from './transition.mjs';

const target = {id:'item',identifier:'QA-10'};
async function replay(change = () => {}) {
  const issues = [{...target, stateId:'state-todo'}, {id:'neighbor', stateId:'state-started'}];
  const names = {'state-todo':'Todo','state-started':'In Progress','state-done':'Done'};
  const state = async () => ({issues:structuredClone(issues)});
  const external = async id => {
    assert.equal(id,target.id);
    return {...target,title:'Example',description:'Original',state:{id:issues[0].stateId,name:names[issues[0].stateId]}};
  };
  const row = {};
  await transitionIssue(row,target,{state,external,execute:async input=>{
    const stateId = issues[0].stateId === 'state-todo' ? 'state-started' : 'state-done';
    assert.deepEqual(input,{issue_id:target.id,changes:{stateId}});
    issues[0].stateId = stateId;
    const issue = {...await external(target.id),url:'https://tracker.example.test/issue/QA-10'};
    const call = {request:{query:'mutation($id:String!) { issueUpdate }',variables:{id:target.id,input:{stateId}}},status:200,response:{data:{issueUpdate:{success:true,issue}}}};
    const entry = {slot:'released',result:'executed',workflow:{version_id:'v1'},
      one_time_approval:{decision_status:200,execution_id:'run',workflow_version_id:'v1'},provider_calls:[call]};
    change(entry,issues);
    return entry;
  }});
  return row.actual.transitions.map(issue=>issue.state.name);
}

test('reopens the original issue after both approved mutations',async()=>{
  assert.deepEqual(await replay(),['In Progress','Done']);
});
test('a standing grant also counts as approval',async()=>{
  assert.deepEqual(await replay(entry=>{delete entry.one_time_approval;entry.authority_id='synthetic';}),['In Progress','Done']);
});
const blocked = (entry,issues) => {
  entry.result='blocked';
  entry.provider_calls=[];
  delete entry.one_time_approval;
  issues[0].stateId='state-todo';
};
for(const [reason,change] of [
  ['duplicate write',entry=>entry.provider_calls.push(entry.provider_calls[0])],
  ['missing write',entry=>{entry.provider_calls=[];}],
  ['wrong target',entry=>{entry.provider_calls[0].request.variables.id='neighbor';}],
  ['missing provider title',entry=>{delete entry.provider_calls[0].response.data.issueUpdate.issue.title;}],
  ['missing provider state name',entry=>{delete entry.provider_calls[0].response.data.issueUpdate.issue.state.name;}],
  ['stale readback',(_,issues)=>{issues[0].stateId='state-todo';}],
  ['changed neighbor',(_,issues)=>{issues[1].stateId='state-done';}],
  ['write without approval',(entry,issues)=>{const calls=entry.provider_calls;blocked(entry,issues);entry.provider_calls=calls;}],
  ['failed approved run',(entry,issues)=>{blocked(entry,issues);entry.discrepancy={stage:'allow-once',message:'the approved run ended failed'};}],
]){
  test('a product failure: '+reason,async()=>assert.rejects(replay(change),ProductDiscrepancy));
}
for(const [reason,change,message] of [
  ['edited control',entry=>{entry.slot='control';},/control/],
  ['missing approval',entry=>{delete entry.one_time_approval;},/no approval/],
  ['refused decision',entry=>{entry.one_time_approval.decision_status=409;},/no approval/],
  ['approval for another version',entry=>{entry.one_time_approval.workflow_version_id='v2';},/no approval/],
  ['lost run after the decision',entry=>{
    entry.result='blocked';
    entry.one_time_approval={approval_clicked:true,decision_status:200};
    entry.diagnostic={stage:'allow-once',message:'no finished live run'};
  },/stopped at allow-once: no finished live run/],
  ['early stop',(entry,issues)=>{blocked(entry,issues);entry.diagnostic={stage:'model-setup',message:'settings not applied'};},
    /stopped at model-setup: settings not applied/],
]){
  test('not a product failure: '+reason,async()=>assert.rejects(replay(change),error=>
    !(error instanceof ProductDiscrepancy)&&message.test(error.message)));
}
