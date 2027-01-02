import assert from 'node:assert/strict';

export function assertReturningCohort(observed, cohort) {
  const ids=cohort.data.map(({id})=>id);
  const total=cohort.total_count;
  assert.equal(observed.recipe_runs.length,2);
  for (const run of observed.recipe_runs) {
    assert.deepEqual(run.provider_status,[200]);
    assert.deepEqual(run.contact_ids,ids);
  }
  assert.deepEqual(observed.states,[{present:true,value:total},{present:true,value:total}]);
  assert.deepEqual(observed.recipe_runs.map(({summary})=>{
    const {due_count,prior_total,new_since_last_sweep}=summary?.output_preview??{};
    return {due_count,prior_total,new_since_last_sweep};
  }),[
    {due_count:ids.length,prior_total:null,new_since_last_sweep:null},
    {due_count:ids.length,prior_total:total,new_since_last_sweep:0},
  ]);
  assert.deepEqual(observed.message_requests,[]);
}
