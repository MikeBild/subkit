import test from 'node:test';
import assert from 'node:assert/strict';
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
    const call = {request:{variables:{id:target.id,input:{stateId}}},status:200,response:{data:{issueUpdate:{success:true,issue}}}};
    const entry = {slot:'released',result:'executed',authority_id:'synthetic',provider_calls:[call]};
    change(entry,issues);
    return entry;
  }});
  return row.actual.transitions.map(issue=>issue.state.name);
}

test('reopens the original issue after both approved mutations',async()=>{
  assert.deepEqual(await replay(),['In Progress','Done']);
});
for(const [reason,change] of [
  ['edited control',entry=>{entry.slot='control';}],
  ['missing approval',entry=>{delete entry.authority_id;}],
  ['duplicate write',entry=>entry.provider_calls.push(entry.provider_calls[0])],
  ['wrong target',entry=>{entry.provider_calls[0].request.variables.id='neighbor';}],
  ['missing provider title',entry=>{delete entry.provider_calls[0].response.data.issueUpdate.issue.title;}],
  ['missing provider state name',entry=>{delete entry.provider_calls[0].response.data.issueUpdate.issue.state.name;}],
  ['stale readback',(_,issues)=>{issues[0].stateId='state-todo';}],
  ['changed neighbor',(_,issues)=>{issues[1].stateId='state-done';}],
  ['approval refused',(entry,issues)=>{entry.result='blocked';entry.provider_calls=[];issues[0].stateId='state-todo';}],
]){
  test('rejects '+reason,async()=>assert.rejects(replay(change),assert.AssertionError));
}
