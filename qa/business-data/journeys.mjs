import {createServer} from "node:http";
import {deliveryGoals} from "./delivery-goals.mjs";
import assert from "node:assert/strict";
import { readFileSync, writeFileSync } from "node:fs";
import { setTimeout as delay } from "node:timers/promises";

const {chromium} = await import(process.env.QA_PLAYWRIGHT_MODULE || "playwright");
import { Script } from "node:vm";
import { decisionGoals, selectGoals } from "./decision-goals.mjs";
import { batchGoals } from "./batch-goals.mjs";
import { additionalGoals } from "./additional-goals.mjs";
import { berlinCutoff, consumeBerlinCutoff } from "./berlin-cutoff.mjs";
import { PIN } from '../release-pin.mjs';

const delivery = process.env.QA_BUSINESS_DELIVERY === "1";
const onlyBatch = process.env.QA_BUSINESS_BATCH === "1";
const onlyDecisions = process.env.QA_BUSINESS_DECISIONS === "1";
const syntaxOnly = process.argv.includes("--check-fixtures");
const base = process.env.QA_BASE;
let key;
const evidence = process.env.QA_HISTORY_OUTPUT || process.env.QA_RUNTIME + "/evidence";
const documentation = `https://github.com/MikeBild/subkit/blob/${PIN.tag}/apps/engine/src/http/reference/sandbox-data-tools.en.md`;
const report = { schema_version: 1, release: process.env.QA_RELEASE_TAG, documentation, cases: [] };
let readerKey;
let secondReaderKey;

async function http(path, expected, options = {}) {
  const credential = options.key === undefined ? key : options.key;
  const response = await fetch(base + path, { method: options.method || "GET",
    headers: { ...(credential ? { authorization: "Bearer " + credential } : {}), ...(options.body === undefined ? {} : { "content-type": "application/json" }),
      ...(options.dev && {"x-subkit-environment":"dev"}) },
    ...(options.body === undefined ? {} : { body: JSON.stringify(options.body) }), signal: AbortSignal.timeout(30000) });
  const body = await response.json().catch(() => null);
  assert.equal(response.status, expected, path + " returned " + response.status + " " + (body?.code ?? ""));
  return body;
}
async function completed(id, credential) {
  for (let i = 0; i < 50; i++) {
    const row = await http("/v1/executions/" + id, 200, { key: credential });
    if (!["queued", "running", "pending"].includes(row.status)) return row;
    await delay(300);
  }
  return http("/v1/executions/" + id, 200, { key: credential });
}
function save() {
  writeFileSync(evidence + "/result.json", JSON.stringify(report, null, 2) + "\n", { mode: 0o600 });
  writeFileSync(evidence + "/spec-results.json", JSON.stringify({ schema_version: 1, release: process.env.QA_RELEASE_TAG,
    cases: report.cases.map(({ id, title, status, steps }) => ({ id, title, status, steps })) }, null, 2) + "\n", { mode: 0o600 });
}
const baselineGoals = [
  { id:"invoice-payment-reconciliation", persona:"Accounts receivable specialist", title:"Reconcile an invoice payment with exact decimal amounts",
    input:{invoice_id:"INV-204",subtotal:"19.90",fee:"4.95",paid:"24.85"}, expected:"INV-204|24.85|0.00",
    expression:'const p=input.input;const due=sk.money.add(p.subtotal,p.fee);return {result_markdown:p.invoice_id+"|"+due+"|"+sk.money.round(sk.money.sub(due,p.paid),2,"halfEven")};' },
  { id:"partner-roster-csv-roundtrip", persona:"Partner operations coordinator", title:"Round-trip a quoted multiline partner roster and keep formula-safe CSV export",
    input:{csv:"name,note\r\nAda,\"Line one\nLine two\""}, expected:"{\"name\":\"Ada\",\"note\":\"Line one\\nLine two\",\"formulaSafe\":true}",
    expression:`const parsed=sk.csv.parse(input.input.csv,{header:true});const r=sk.csv.parse(sk.csv.stringify(parsed,{header:true}),{header:true});const rendered=sk.csv.stringify([["=1+1"]],{header:false});return {result_markdown:JSON.stringify({name:r[0].name,note:r[0].note,formulaSafe:rendered===JSON.stringify("'=1+1")})};` },
  { id:"berlin-booking-cutoff", persona:"Booking operations planner", title:"Resolve a Berlin DST booking cutoff with an explicit earlier occurrence",
    input:{local_cutoff:berlinCutoff.wall}, expected:berlinCutoff.instant,
    expression:'return {result_markdown:sk.date.parse(input.input.local_cutoff,{zone:"Europe/Berlin",disambiguation:"earlier"}).instant};',
    async consumer(proof) { return consumeBerlinCutoff(proof); } },
  { id:"inventory-sku-reconciliation", persona:"Warehouse controller", title:"Reconcile inventory changes by unique SKU",
    input:{expected:[{sku:"A1",quantity:4},{sku:"B2",quantity:2}],counted:[{sku:"A1",quantity:4},{sku:"B2",quantity:3},{sku:"C3",quantity:1}]},
    expected:'{"added":[{"sku":"C3","quantity":1}],"removed":[],"updated":[{"key":"B2","before":{"sku":"B2","quantity":2},"after":{"sku":"B2","quantity":3}}]}',
    expression:'const p=input.input;return {result_markdown:JSON.stringify(sk.diff.records(p.expected,p.counted,{key:"sku"}))};' },
  { id:"supplier-xml-mixed-content", persona:"Supplier data steward", title:"Preserve supplier XML mixed content in a normalized document",
    input:{xml:'<supplier z="2" b="1">Hello <name>world</name>!</supplier>'}, expected:'<supplier b="1" z="2">Hello <name>world</name>!</supplier>',
    expression:'return {result_markdown:sk.xml.build(sk.xml.parse(input.input.xml))};' },
  { id:"localized-weekly-report", persona:"Regional operations manager", title:"Produce a localized German weekly operations report",
    input:{team:"Nord",orders:3}, expected:"Wochenbericht Nord: 3 Bestellungen",
    expression:'return {result_markdown:sk.template.render("Wochenbericht {{team}}: {{orders}} Bestellungen",input.input)};' },
];

const baselineIds = new Set(baselineGoals.map(goal => goal.id));
const goals = selectGoals(delivery ? deliveryGoals : onlyBatch ? batchGoals() : onlyDecisions ? decisionGoals() : [...baselineGoals, ...additionalGoals],
  process.env.QA_BUSINESS_ONLY);
for (const goal of goals) {
  for (const expression of [goal.prepare,goal.expression].filter(Boolean)) new Script("function fixture(input) {" + expression + "\n}");
}
if (syntaxOnly) process.exit(0);
assert.equal(new URL(base).hostname, "127.0.0.1");
const boot = await http("/v1/bootstrap/complete", 200, { method: "POST", body: {
  token: readFileSync(process.env.QA_RUNTIME + "/bootstrap-token", "utf8"),
  admin_email: "business-qa@example.test", tenant_name: "Synthetic business QA",
  llm_provider: "mock", llm_api_key: "mock",
} });
key = boot.api_key;
key = (await http("/v1/identity/api-keys", 201, { method: "POST", body: {
  owner_kind: "user", owner_id: boot.user_id, name: "Synthetic QA operator",
  expires_at: new Date(Date.now() + 3600000).toISOString(),
} })).plaintext_key;

const received = [];
let receiver, connector;
if (delivery) {
  await http("/v1/settings/egress.mode", 200, {method:"PUT",body:{value:"permissive"}});
  receiver = createServer(async (req, res) => {
    if (req.method !== "POST" || !["/payroll","/inventory"].includes(req.url)) {
      res.writeHead(404).end();
      return;
    }
    let raw = "";
    for await (const chunk of req) raw += chunk;
    const payload = JSON.parse(raw);
    const receipt = {id:received.length+1, path:req.url, payload};
    received.push(receipt);
    res.writeHead(201, {"content-type":"application/json"}).end(JSON.stringify(receipt));
  });
  await new Promise(resolve=>receiver.listen(0,"127.0.0.1",resolve));
  receiver.unref();
  connector = await http("/v1/connectors", 201, {method:"POST",body:{
    name:"Owned synthetic business receiver", slug:"qa-business-receiver", driver:"http",
    environment:"dev", auth_type:"none", base_url:"http://127.0.0.1:"+receiver.address().port,
  }});
  report.receiver = received;
}

const consumerRole = await http("/v1/rbac/roles", 201, { method: "POST", body: {
  name: "Business output reader", description: "Read only synthetic persisted workflow output",
} });
for (const permission of ["workflow:read", "execution:read"]) {
  await http("/v1/rbac/roles/" + consumerRole.id + "/permissions", 200, {
    method: "POST", body: { permission },
  });
}
async function issueReader(label) {
  const user = await http("/v1/identity/users", 201, { method: "POST", body: {
    email: label + "@example.test", display_name: label, role: "member", invite: {},
  } });
  const redemption = await http("/v1/identity/invites/redeem", 200, { key: null, method: "POST",
    body: { token: user.invite.plaintext_token } });
  assert.equal(redemption.user_id, user.id);
  await http("/v1/rbac/users/" + user.id + "/role", 200, { method: "POST", body: { role_id: consumerRole.id } });
  const issued = await http("/v1/identity/api-keys", 201, { method: "POST", body: {
    owner_kind: "user", owner_id: user.id, name: label, expires_at: new Date(Date.now() + 3600000).toISOString(),
  } });
  return issued.plaintext_key;
}
readerKey = await issueReader("business-report-reader");
secondReaderKey = await issueReader("business-handoff-reader");

async function captureExecution(draft, goal, input, attempt, credential) {
  const started = await http("/v1/executions", 200, { method: "POST", dev:onlyDecisions || delivery, body: {
    source:"saved", workflow_id:draft.workflow_id, input,
    ...(draft.authority && {execution_authority_id:draft.authority}), idempotency_key:"business-"+goal.id+attempt,
  } });
  assert.ok(started.execution_id);
  const row = await completed(started.execution_id, credential);
  const list = await http("/v1/executions?workflow_id="+draft.workflow_id, 200, { key: credential });
  const steps = await http("/v1/executions/"+started.execution_id+"/steps", 200, { key: credential });
  const result = steps.items.find(value => value.step_key === "business-result");
  const actual = { execution_id:started.execution_id,workflow_id:row.workflow_id,workflow_version_id:row.workflow_version_id,
    input:row.input,status:row.status,result_markdown:row.result_markdown,step_status:result?.status,
    step_output:result?.output_preview,error_code:result?.error?.code,error_message:result?.error?.message,listed:list.items.some(entry=>entry.id===started.execution_id) };
  assert.equal(row.id, started.execution_id);
  assert.equal(row.workflow_id, draft.workflow_id);
  assert.equal(row.workflow_version_id, draft.version_id);
  if (draft.authority) assert.equal(row.execution_authority_id,draft.authority);
  assert.deepEqual(row.input, input);
  assert.ok(actual.listed);
  return actual;
}

function assertPublished(actual, expected) {
  assert.equal(actual.status, "succeeded");
  assert.equal(actual.step_status, "succeeded");
  const decode = value => expected.startsWith("{") ? JSON.parse(value) : value;
  assert.deepEqual(decode(actual.result_markdown), decode(expected));
  assert.deepEqual(decode(actual.step_output.result_markdown), decode(expected));
}

async function approvalPage(browser) {
  const page = await browser.newPage();
  if (delivery) await page.context().route("**/*", route => new URL(route.request().url()).origin === base
    ? route.continue() : route.abort());
  await page.goto(base);
  await page.getByTestId("auth-provider-api-key").click();
  const field = page.locator('input[name="api_key"]').filter({ visible: true }).first();
  await field.fill(key);
  await field.locator("xpath=ancestor::form").locator('button[type="submit"]').click();
  await field.waitFor({ state: "hidden" });
  await page.waitForURL(/\/cockpit(?:[/?#]|$)/);
  if (delivery) {
    const skip=page.getByTestId("setup-skip").filter({visible:true});
    const nav=page.getByTestId("nav-workflows").filter({visible:true});
    await nav.or(skip).first().waitFor();
    if (await skip.isVisible()) await skip.click();
    await nav.first().waitFor();
  }
  return page;
}

async function visualApproval(page, path, draft, item) {
  await page.goto(base+"/cockpit/workflows/"+draft.workflow_id+"#workflow-automation");
  await page.getByTestId("workflow-automation").getByRole("button",{name:/approve/i}).first().click();
  const dialog = page.getByTestId("authority-grant-dialog");
  await dialog.waitFor();
  item.approvalDialog = await dialog.innerText();
  await dialog.screenshot({path:evidence+"/"+item.id+"-approval.png"});
  const [response] = await Promise.all([
    page.waitForResponse(r=>r.request().method()==="POST" && new URL(r.url()).pathname===path+"/execution-authorities"),
    page.getByTestId("authority-grant-confirm").filter({visible:true}).first().click(),
  ]);
  const body = await response.json();
  return {http:response.status(),id:body.id,code:body.code};
}

async function visibleRun(page, item, run, attempt) {
  await page.goto(base+"/cockpit/runs/"+run.execution_id);
  const unique = item.id.startsWith("payroll") ? (attempt==="second" ? "PAY-UP" : "PAY-EVEN") : "C3";
  if (attempt === "rejected") {
    const stepsToggle = page.getByTestId('run-detail-steps-toggle'); if (await stepsToggle.getAttribute('aria-expanded') === 'false') await stepsToggle.click();
    await page.getByTestId("run-detail-step-0").click();
    await page.getByTestId("run-step-technical-toggle").click();
  }
  const text = attempt === "rejected"
    ? page.getByTestId("run-step-error").getByText(/Duplicate record key/i).filter({visible:true}).first()
    : page.getByTestId("run-detail-result").getByText(new RegExp(unique)).filter({visible:true}).first();
  await text.waitFor({timeout:15000});
  await page.screenshot({path:evidence+"/"+item.id+"-"+attempt+".png", mask:[page.getByText(/@example\.test/).filter({visible:true})]});
  return (await text.innerText()).slice(0,1500);
}

async function run(goal, page, browser) {
  const item = {id:goal.id,title:goal.title,persona:goal.persona,documentation,status:"running",steps:[]};
  report.cases.push(item);
  let stage = "create-workflow";
  const receiverOffset = received.length;
  const receiverPath = goal.id.startsWith("payroll") ? "/payroll" : "/inventory";
  const step = (id, action, expected, actual) => item.steps.push({id,action,expected,actual,status:"passed",evidence:"result.json"});
  try {
    const resultStep = {id:"business-result",kind:"transform",language:"javascript",expression:goal.expression};
    const draft = await http("/v1/workflows/drafts",201,{method:"POST",body:{definition:{
      name:"QA "+goal.title,slug:"qa-business-"+goal.id,input_schema:{type:"object"},
      steps:[...(goal.prepare ? [{id:"prepare",kind:"transform",language:"javascript",expression:goal.prepare}] : []),
        resultStep, ...(delivery ? [{id:"dispatch",kind:"request",depends_on:["business-result"],method:"POST",path:receiverPath,
          connector_id:connector.id, body:{result:"${scope.business-result.data.result_markdown}"},
          boundary:{variables:{},max_body_bytes:4096,max_calls:1}},
          {id:"published",kind:"transform",depends_on:["dispatch"],language:"javascript",
            expression:'return input.scope["business-result"].data;'}] : [])],
    }}});
    const path = "/v1/workflows/" + draft.workflow_id;
    step(stage,"Create workflow draft","Versioned workflow draft",{workflow_id:draft.workflow_id,version:draft.version_id});
    stage = "approve-workflow";
    const preview = await http(path+"/versions/"+draft.version_id+"/authority-preview?environment=dev",200);
    if (delivery) item.preview = {eligible:preview.eligible_for_repeated_runs,issues:preview.manifest?.issues};
    const approval = delivery ? await visualApproval(page,path,draft,item) : await page.evaluate(async ({path,payload,grant}) => {
      const session = await (await fetch("/v1/cockpit/bootstrap")).json();
      const response = await fetch(path+(grant?"/execution-authorities":"/activate-draft"),{method:"POST",headers:{
        "content-type":"application/json","x-subkit-csrf":session.csrf_token,
      },body:JSON.stringify(payload)});
      const value = await response.json();
      return {http:response.status,code:value.code,id:value.id};
    },{path,grant:onlyDecisions,payload:{workflow_version_id:draft.version_id,
      ...(!onlyDecisions && {expected_current_version_id:null}),
      expected_manifest_digest:preview.digest,execution_environment:"dev",
      ...(onlyDecisions && {activation:{expected_current_version_id:null},valid_from:preview.suggested_bounds.valid_from,
        valid_until:new Date(Date.now()+1800000).toISOString(),max_runs:3,start_run:false})}});
    if (onlyDecisions || delivery) draft.authority = approval.id;
    item.approval = approval;
    assert.equal(approval.http,onlyDecisions||delivery?201:200);
    if (onlyDecisions || delivery) assert.ok(draft.authority);
    assert.equal((await http(path,200)).current_version_id,draft.version_id);
    step(stage,"Approve exact draft in browser","Active version matches reviewed digest",approval);
    const credential = baselineIds.has(goal.id) ? key : readerKey;
    if (goal.rejectedInput) {
      stage = "reject-without-publishing";
      const rejected = await captureExecution(draft, goal, goal.rejectedInput, "-rejected", credential);
      item.rejected = rejected;
      const pending = { status:"failed", step_status:"failed", error_code:"transform_error", result_markdown:null, step_output:null };
      for (const [field, value] of Object.entries(pending)) assert.equal(rejected[field], value);
      assert.ok(rejected.error_message?.toLowerCase().includes(goal.rejection.toLowerCase()), rejected.error_message);
      if (delivery) {
        assert.equal(received.length,receiverOffset);
        item.rejectedVisible = await visibleRun(page,item,rejected,"rejected");
      }
      step(stage, "Submit invalid business data and reopen the persisted failure", pending, rejected);
    }
    stage = "persisted-readback";
    const actual = await captureExecution(draft, goal, goal.input, "", credential);
    item.execution = actual;
    if (goal.expectedRows) {
      assert.equal(actual.status,"succeeded");
      assert.equal(actual.step_status,"succeeded");
      assert.equal(actual.result_markdown,actual.step_output.result_markdown);
    } else assertPublished(actual, goal.expected);
    if (item.rejected) assert.notEqual(actual.execution_id, item.rejected.execution_id);
    const expected = { status:"succeeded", result_markdown:goal.expected ?? "CSV decoded by destination", workflow_id:draft.workflow_id };
    step(stage, "Read persisted execution and step output by ID", expected, actual);
    if (delivery) {
      stage = "visible-run-and-receiver";
      assert.deepEqual(received.slice(receiverOffset).map(row=>[row.path,JSON.parse(row.payload.result)]),
        [[receiverPath,JSON.parse(goal.expected)]]);
      item.visible = await visibleRun(page,item,actual,"success");
    }
    if (goal.consumer) {
      stage = "independent-consumer";
      const observation = await goal.consumer(actual, browser, goal.input);
      step(stage, "Open persisted output as the separate read-only consumer", "Public readback matches independent consumer interpretation", observation);
    }
    if (goal.second) {
      stage = "second-regional-readback";
      const second = await captureExecution(draft, goal, goal.second.input, "-second", secondReaderKey);
      item.second = second;
      assert.notEqual(second.execution_id, actual.execution_id);
      assertPublished(second, goal.second.expected);
      const observation = delivery ? await visibleRun(page,item,second,"second") :
        await goal.consumer(second, browser, goal.second.input);
      if (delivery) {
        await delay(750);
        assert.deepEqual(received.slice(receiverOffset).map(row=>[row.path,JSON.parse(row.payload.result)]),
          [goal.expected,goal.second.expected].map(value=>[receiverPath,JSON.parse(value)]));
      }
      step(stage, "Open the separate regional execution with the second read-only consumer",
        { result_markdown:goal.second.expected }, { execution: second, consumer: observation });
    }
    item.status = "passed";
  } catch (error) {
    item.status = "failed";
    item.diagnostic = {stage,kind:error.name,message:String(error.message).slice(0,300),
      source:error.stack?.match(/business-data\/journeys\.mjs:\d+:\d+/)?.[0]};
    item.steps.push({id:stage,action:"Execute and read back the business workflow",expected:"Succeeded persisted run",
      actual:item.diagnostic,status:"failed",evidence:"result.json"});
  } finally {
    if (delivery) item.receiver = received.slice(receiverOffset);
    save();
  }
}
report.started_at = new Date().toISOString();
const browser = await chromium.launch({executablePath:process.env.QA_CHROMIUM_EXECUTABLE??"/usr/bin/chromium"});
try {
  const page = await approvalPage(browser);
  for (const goal of goals) await run(goal,page,browser);
} finally {
  await browser.close();
  receiver?.close();
  report.finished_at = new Date().toISOString();
  report.status = report.cases.length===goals.length && report.cases.every(item=>item.status==="passed")?"passed":"failed";
  save();
  console.log(JSON.stringify(report.cases.map(({id,status,diagnostic})=>({id,status,diagnostic}))));
}
process.exitCode = report.status==="passed"?0:1;
