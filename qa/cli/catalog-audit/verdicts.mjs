const equal = (a,b) => JSON.stringify(a) === JSON.stringify(b);
const verdict = (ok, expected, actual) => ({status:ok?'passed':'failed',expected,actual});
export function ledger(expected, actual) {
  const seenHttp=new Set(),seenExport=new Set();
  for(let position=0;position<Math.max(expected.length,actual.length);position++){
    for(const [channel,ids,seen] of [['http',expected,seenHttp],['export',actual,seenExport]]){
      if(position<ids.length && seen.has(ids[position]))
        return verdict(false,{count:501,ids:expected},{count:actual.length,ids:actual,firstDivergence:position,channel,field:'id',duplicateId:ids[position]});
      seen.add(ids[position]);
    }
    if(expected[position]!==actual[position])
      return verdict(false,{count:501,ids:expected},{count:actual.length,ids:actual,firstDivergence:position,channel:position>=expected.length?'http':'export',field:'id'});
  }
  return verdict(expected.length===501 && actual.length===501,
    {count:501,ids:expected},{count:actual.length,ids:actual,firstDivergence:null});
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
  const errors=actual.rejection?.details?.fieldErrors?.aliases;
  const lengthError=actual.rejection?.code==='bad_request'
    && actual.rejection?.message==='request validation failed'
    && Array.isArray(errors) && errors.includes('Too big: expected string to have <=80 characters');
  return verdict(lengthError && Object.entries(expected).every(([k,v])=>equal(actual[k],v)),
    {...expected,rejection:'alias string length must be at most 80 characters'},actual);
}

export function auditFilters(rows, expected, channel) {
  for (const [position,event] of rows.entries()) {
    if(event===null || typeof event!=='object' || Array.isArray(event))
      return verdict(false,{event:'audit event object'},{channel,firstDivergence:position,field:'event',event});
    if(typeof event.id!=='string'||event.id.trim().length===0)
      return verdict(false,{id:'nonempty event ID string'},{channel,firstDivergence:position,field:'id',event});
    for (const [field,value] of Object.entries(expected)) {
      if(event[field]!==value) return verdict(false,expected,{channel,firstDivergence:position,field,event});
    }
  }
  return verdict(true,expected,{channel,count:rows.length});
}
