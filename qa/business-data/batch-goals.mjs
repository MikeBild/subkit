import assert from "node:assert/strict";
import {execFileSync} from "node:child_process";
import {fileURLToPath} from "node:url";

const oracle = (kind, input) => JSON.parse(execFileSync("python3",
  [fileURLToPath(new URL("./batch-oracle.py", import.meta.url)), kind],
  {input: JSON.stringify(input), encoding: "utf8"}));

const payout = {
  batch: "SETTLE-702",
  invoices: {"INV-001":"50.00","INV-002":"30.00","INV-003":"10.00"},
  payments: [
    {invoice:"INV-002",amount:"16.015"},{invoice:"INV-001",amount:"19.995"},
    {invoice:"INV-001",amount:"10.005"},{invoice:"INV-002",amount:"14.00"},
    {invoice:"INV-003",amount:"9.995"},
  ],
};
const corrected = {...payout, batch:"SETTLE-702-CORRECTED", payments:
  payout.payments.map((payment,index)=>index===0?{...payment,amount:"16.00"}:payment)};
const manifest = {
  incoming:'order,sku,instructions\r\n"00017","SKU-8","Door ""A"", bell\r\nkeep dry"\r\n"00029","SKU-2","Zürich, loading gate"\r\n',
  lanes: {"00017":"D-04","00029":"D-09"},
};
const expectedManifest = [
  {order:"00017",lane:"D-04",sku:"SKU-8",instructions:'Door "A", bell\r\nkeep dry'},
  {order:"00029",lane:"D-09",sku:"SKU-2",instructions:"Zürich, loading gate"},
];
const payroll = {period:"PAY-1101",zone:"America/New_York",rate:"23.35",
  shifts:[{id:"SHIFT-A",start:"2026-11-01T00:45:00",end:"2026-11-01T01:15:00",fold:"earlier"},
          {id:"SHIFT-B",start:"2026-11-01T00:45:00",end:"2026-11-01T01:15:00",fold:"later"}]};

function jsonGoal(kind, config) {
  return {...config, expected:JSON.stringify(oracle(kind,config.input)),
    ...(config.second && {second:{input:config.second,expected:JSON.stringify(oracle(kind,config.second))}}),
    async consumer(proof,_browser,input) {
      const actual=JSON.parse(proof.result_markdown);
      const expected=oracle(kind,input);
      assert.deepEqual(actual,expected);
      return {parser:kind==="payout"?"Python Decimal":"Python zoneinfo and Decimal",actual,expected};
    }};
}

export function batchGoals() {
  return [
    jsonGoal("payout",{
      id:"payout-allocate-partials-and-isolate-overpayment",persona:"Bank payout reconciler",
      title:"Allocate a bank batch without closing a partial payment or posting an overpayment",
      input:payout,second:corrected,
      prepare:`const p=input.input;const totals={};
for(const row of p.payments){sk.assert(Object.hasOwn(p.invoices,row.invoice),"Unknown invoice");totals[row.invoice]=sk.money.add(totals[row.invoice]??"0",row.amount);}
return totals;`,
      expression:`const p=input.input,totals=input.scope.prepare.data;
const amount=value=>sk.money.round(value,2,"halfEven");
const allocations=Object.entries(p.invoices).map(([invoice,due])=>{
 const paid=amount(totals[invoice]??"0"), balance=amount(sk.money.sub(due,paid)), order=sk.money.compare(balance,"0");
 return {invoice,paid,balance,decision:order<0?"review_overpayment":order>0?"leave_open":"close"};
});
return {result_markdown:JSON.stringify({batch:p.batch,allocations})};`,
    }),
    {
      id:"warehouse-ingest-fulfillment-manifest-and-assign-lanes",persona:"Warehouse fulfillment dispatcher",
      title:"Accept a supplier CSV and hand the carrier both orders with correctly matched loading lanes",
      input:manifest,expectedRows:expectedManifest,
      prepare:`const p=input.input;const rows=sk.csv.parse(p.incoming,{header:true});
return rows.map(row=>{sk.assert(Object.hasOwn(p.lanes,row.order),"Missing order lane");return {order:row.order,lane:p.lanes[row.order],sku:row.sku,instructions:row.instructions};});`,
      expression:`return {result_markdown:sk.csv.stringify(input.scope.prepare.data,{header:true,columns:["order","lane","sku","instructions"]})};`,
      async consumer(proof) {
        const actual=oracle("manifest",proof.result_markdown);
        assert.deepEqual(actual,expectedManifest);
        return {parser:"Destination Python CSV strict parser",actual,expected:expectedManifest};
      },
    },
    jsonGoal("payroll",{
      id:"payroll-reconcile-shifts-ending-in-dst-overlap",persona:"Payroll reviewer",
      title:"Calculate paid time for two shifts ending at distinct occurrences of the same local time",
      input:payroll, rejectedInput:{...payroll,shifts:payroll.shifts.map(({fold,...shift})=>shift)},
      rejection:"Ambiguous or nonexistent local time",
      expression:`const p=input.input;
const shifts=p.shifts.map(shift=>{
 const start=sk.date.parse(shift.start,{zone:p.zone}).instant;
 const end=sk.date.parse(shift.end,{zone:p.zone,disambiguation:shift.fold}).instant;
 const minutes=(Date.parse(end)-Date.parse(start))/60000;
 const gross=sk.money.div(sk.money.mul(String(minutes),p.rate),"60",2,"halfEven");
 return {id:shift.id,start,end,minutes,gross};
});
return {result_markdown:JSON.stringify({period:p.period,shifts})};`,
    }),
  ];
}
