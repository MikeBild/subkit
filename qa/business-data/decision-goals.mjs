import assert from "node:assert/strict";
import {execFileSync} from "node:child_process";
import {fileURLToPath} from "node:url";

const oraclePath = fileURLToPath(new URL("./decision-oracle.py", import.meta.url));
function oracle(input) {
  return JSON.parse(execFileSync("python3", [oraclePath], {
    input: JSON.stringify(input), encoding: "utf8",
  }));
}
function goal(config) {
  const proposed = oracle(config.input);
  return {
    ...config,
    expected: JSON.stringify(proposed),
    ...(config.second && {second: {
      input: config.second,
      expected: JSON.stringify(oracle(config.second)),
    }}),
    async consumer(proof, _browser, input) {
      const expected = oracle(input);
      const actual = JSON.parse(proof.result_markdown);
      assert.deepEqual(actual, expected);
      // The literal criterion values guard against a fault in the oracle itself.
      if (config.criterion) for (const [field, value] of Object.entries(config.criterion)) assert.equal(actual[field], value, field);
      return {
        oracle: "entries" in input ? "Python Decimal ROUND_HALF_EVEN" : "Python zoneinfo fold and UTC round-trip",
        expected, actual, delivery: "persisted reader output",
        ...(config.criterion && {criterion: config.criterion}),
      };
    },
  };
}

// Journey appointment-rebook-dst-gap: 02:30 Chicago does not exist on 2026-03-08; the later
// point in time is 03:30 Chicago, which New York shows as 04:30 for the same instant.
export const appointmentCriterion = Object.freeze({
  confirmed: "2026-03-08T03:30-05:00",
  instant: "2026-03-08T08:30:00Z",
  recipient: "2026-03-08T04:30-04:00",
});

// Journey appointment-select-later-dst-fold: 01:30 New York happens twice on 2026-11-01; the later
// instance keeps 01:30 at UTC−05:00 (06:30 UTC), which Phoenix (UTC−07:00, no DST) shows as 23:30 the day before.
export const foldCriterion = Object.freeze({
  confirmed: "2026-11-01T01:30-05:00",
  instant: "2026-11-01T06:30:00Z",
  recipient: "2026-10-31T23:30-07:00",
});

// Selects the goals named in a space- or comma-separated list; an empty list keeps all of them.
export function selectGoals(goals, only) {
  const ids = String(only ?? "").split(/[\s,]+/).filter(Boolean);
  if (ids.length === 0) return goals;
  const unknown = ids.filter(id => !goals.some(goal => goal.id === id));
  if (unknown.length) throw new Error("Unknown business-data journey: " + unknown.join(", "));
  return goals.filter(goal => ids.includes(goal.id));
}

export function decisionGoals() {
  const entries = ["24.505", "24.515", "-12.345", "-12.355", "0.125"];
  const settlement = goal({
    id:"half-even-reconcile-mixed-statement", persona:"Finance statement reconciler",
    title:"Release only a statement whose posted charges and credit notes reconcile",
    input:{batch:"ST-214", entries, statement:"24.44"},
    second:{batch:"ST-215", entries, statement:"24.43"},
    expression:`const p=input.input;
const posted=p.entries.map(value=>sk.money.round(value,2,"halfEven"));
const total=sk.money.round(posted.reduce((sum,value)=>sk.money.add(sum,value),"0"),2,"halfEven");
const variance=sk.money.round(sk.money.sub(total,p.statement),2,"halfEven");
return {result_markdown:JSON.stringify({batch:p.batch,posted,total,statement:p.statement,variance,
decision:sk.money.compare(variance,"0")===0?"release":"investigate"})};`,
  });
  assert.equal(oracle(settlement.input).decision, "release");
  assert.equal(oracle(settlement.second.input).variance, "0.01");
  const appointmentExpression = `const p=input.input;
const parsed=sk.date.parse(p.wall,{zone:p.zone,disambiguation:p.choice});
return {result_markdown:JSON.stringify({reference:p.reference,requested:p.wall,choice:p.choice,
confirmed:sk.date.convertZone(parsed.instant,p.zone),instant:parsed.instant,
recipient:sk.date.convertZone(parsed.instant,p.recipientZone)})};`;
  function appointment(id, title, input, criterion) {
    return goal({id,title,persona:"Appointment planner",
      input:{...input,choice:"later"}, rejectedInput:input, criterion,
      rejection:"Ambiguous or nonexistent local time", expression:appointmentExpression});
  }
  return [settlement,
    appointment("appointment-select-later-dst-fold", "Resolve the later occurrence of a double-bookable local appointment",
      {reference:"CALL-FOLD",wall:"2026-11-01T01:30:00",zone:"America/New_York",recipientZone:"America/Phoenix",kind:"fold"},
      foldCriterion),
    appointment("appointment-rebook-dst-gap", "Move an appointment out of a nonexistent local hour with explicit approval",
      {reference:"CALL-GAP",wall:"2026-03-08T02:30:00",zone:"America/Chicago",recipientZone:"America/New_York",kind:"gap"},
      appointmentCriterion),
  ];
}
