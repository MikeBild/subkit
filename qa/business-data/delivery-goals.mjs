export const deliveryGoals = [
  {
    id: "payroll-rounding-policy-delivery", persona: "Payroll operator",
    title: "Post reconciled payroll invoices under the selected rounding policy",
    input: {reference:"PAY-EVEN", policy:"halfEven", lines:["24.505","10.015","-2.345"]},
    expected: JSON.stringify({reference:"PAY-EVEN", policy:"halfEven", lines:["24.50","10.02","-2.34"], total:"32.18"}),
    second: {input:{reference:"PAY-UP", policy:"halfUp", lines:["24.505","10.015","-2.345"]},
      expected:JSON.stringify({reference:"PAY-UP", policy:"halfUp", lines:["24.51","10.02","-2.35"], total:"32.18"})},
    expression: `const p=input.input;
const lines=p.lines.map(line=>sk.money.round(line,2,p.policy));
const total=sk.money.round(lines.reduce((sum,line)=>sk.money.add(sum,line),"0"),2,p.policy);
return {result_markdown:JSON.stringify({reference:p.reference,policy:p.policy,lines,total})};`,
  },
  {
    id:"inventory-reconciliation-dispatch-control", persona:"Inventory steward",
    title:"Dispatch only the corrected SKU reconciliation",
    rejectedInput:{before:[{sku:"B2",quantity:2}], counted:[{sku:"B2",quantity:3},{sku:"B2",quantity:4}]},
    input:{before:[{sku:"A1",quantity:4},{sku:"B2",quantity:2}], counted:[{sku:"B2",quantity:3},{sku:"C3",quantity:1}]},
    expected:JSON.stringify({added:[{sku:"C3",quantity:1}],removed:[{sku:"A1",quantity:4}],
      updated:[{key:"B2",before:{sku:"B2",quantity:2},after:{sku:"B2",quantity:3}}]}),
    rejection:"Duplicate record key",
    expression:'const p=input.input;return {result_markdown:JSON.stringify(sk.diff.records(p.before,p.counted,{key:"sku"}))};',
  },
];
