const equal = (a,b) => JSON.stringify(a) === JSON.stringify(b);
const verdict = (ok, expected, actual) => ({status:ok?'passed':'failed',expected,actual});
export function ledger(expected, actual) {
  const firstDivergence=Array.from({length:Math.max(expected.length,actual.length)},(_,i)=>i).find(i=>expected[i]!==actual[i])??null;
  return verdict(expected.length===501 && new Set(actual).size===501 && firstDivergence===null,
    {count:501,ids:expected},{count:actual.length,ids:actual,firstDivergence});
}
export function purpose(actual,category,id) {
  const expected={purpose:null,purpose_source:null,aliases:['dispatch'],category,id,total:1,intake:1};
  return verdict(Object.entries(expected).every(([k,v])=>equal(actual[k],v)),expected,actual);
}
export function counts(http,cli) {
  const expected={total:3,workflow:1,file:1,intake:1,connector:0,knowledge_source:0,skill:0,task:0};
  return verdict([http,cli].every(row=>Object.entries(expected).every(([k,v])=>row?.[k]===v)),expected,{http,cli});
}
export function alias(actual) {
  const expected={control:200,accepted:200,rejected:400,saved:['🟦'.repeat(80)],after:['🟦'.repeat(80)]};
  return verdict(Object.entries(expected).every(([k,v])=>equal(actual[k],v)),expected,actual);
}
