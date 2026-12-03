import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";

const customerName = 'Müller & <b>Partner</b>';
const reportRows = [
  { supplier: "Grün, GmbH", reference: "=1+1", note: 'Line "one"\nLine two' },
  { supplier: "Ångström", reference: "+0007", note: "Ready" },
];
const trackingQuery = [["filter", "Zürich"], ["filter", "東京 + 50%"], ["order", "PO 42"]];
const validOrder = { order: "PO-71", lines: [{ sku: "B-2", quantity: 3 }] };
const beforeStock = [{ sku: "R-1", quantity: 2 }];
const handoff = "2024-12-31T23:30:00Z";

export const additionalGoals = [
  {
    id: "post-rounded-line-item-vat",
    persona: "Accounts payable reviewer",
    title: "Post a reviewable VAT register entry with explicit line rounding",
    input: { reference: "VAT-QA-71", rate: "0.19", net: ["0.50", "0.50", "9.99"] },
    expected: JSON.stringify({ reference: "VAT-QA-71", rate: "0.19", rounding: "per line, scale 2, halfUp", lineVat: ["0.10", "0.10", "1.90"], netTotal: "10.99", vatTotal: "2.10", gross: "13.09" }),
    expression: `const p=input.input;const sum=values=>values.reduce((total,value)=>sk.money.add(total,value),"0.00");
      const lineVat=p.net.map(line=>sk.money.round(sk.money.mul(line,p.rate),2,"halfUp"));
      const netTotal=sk.money.round(sum(p.net),2,"halfUp");const vatTotal=sk.money.round(sum(lineVat),2,"halfUp");
      return {result_markdown:JSON.stringify({reference:p.reference,rate:p.rate,rounding:"per line, scale 2, halfUp",lineVat,netTotal,vatTotal,gross:sk.money.round(sk.money.add(netTotal,vatTotal),2,"halfUp")})};`,
  },
  {
    id: "reject-invalid-supplier-order-and-record-corrected-resubmission",
    persona: "Supplier order clerk",
    title: "Reject an incomplete supplier order and record its corrected resubmission",
    rejectedInput: { order: "PO-71", lines: [{ sku: "B-2" }] },
    rejection: "SCHEMA_INVALID",
    input: validOrder,
    expected: '{"order":"PO-71","acceptedUnits":3}',
    expression: `const p=input.input;sk.schema.assert({type:"object",required:["order","lines"],properties:{order:{type:"string"},lines:{type:"array",minItems:1,items:{type:"object",required:["sku","quantity"],properties:{sku:{type:"string"},quantity:{type:"integer",minimum:1}}}}}},p);
      return {result_markdown:JSON.stringify({order:p.order,acceptedUnits:p.lines.reduce((total,line)=>total+line.quantity,0)})};`,
  },
  {
    id: "consumer-open-dynamic-columns-spreadsheet-report",
    persona: "Supplier report consumer",
    title: "Open an ordered-column CSV report safely as a separate consumer",
    input: { columns: ["reference", "note", "supplier"], rows: reportRows },
    expected: [
      "reference,note,supplier",
      `"'=1+1","Line ""one""\nLine two","Grün, GmbH"`,
      `"'+0007",Ready,Ångström`,
    ].join("\r\n"),
    expression: `const p=input.input;return {result_markdown:sk.csv.stringify(p.rows,{header:true,columns:p.columns})};`,
    async consumer(proof) {
      const decoded = JSON.parse(execFileSync("python3", ["-c",
        "import csv,io,json,sys; print(json.dumps(list(csv.reader(io.StringIO(sys.stdin.read()),strict=True))))"],
      { input: proof.result_markdown, encoding: "utf8" }));
      const expectedRows = [
        ["reference", "note", "supplier"],
        ["'=1+1", 'Line "one"\nLine two', "Grün, GmbH"],
        ["'+0007", "Ready", "Ångström"],
      ];
      assert.deepEqual(decoded, expectedRows);
      return { parser: "Python csv.reader strict", rows: decoded };
    },
  },
  {
    id: "reject-duplicate-inventory-before-publishing-reconciled-report",
    persona: "Warehouse reporting approver",
    title: "Reject duplicate inventory keys before publishing a reconciliation",
    rejectedInput: { before: beforeStock, counted: [{ sku: "R-1", quantity: 3 }, { sku: "R-1", quantity: 4 }] },
    rejection: "Duplicate record key",
    input: { before: beforeStock, counted: [{ sku: "R-1", quantity: 3 }] },
    expected: '{"added":[],"removed":[],"updated":[{"key":"R-1","before":{"sku":"R-1","quantity":2},"after":{"sku":"R-1","quantity":3}}]}',
    expression: `const p=input.input;return {result_markdown:JSON.stringify(sk.diff.records(p.before,p.counted,{key:"sku"}))};`,
  },
  {
    id: "supplier-tracking-link-retains-repeated-unicode-filters",
    persona: "Supplier logistics coordinator",
    title: "Share a tracking link preserving both regional filters",
    input: { base: "https://tracking.example.invalid/orders", query: trackingQuery },
    expected: "https://tracking.example.invalid/orders?filter=Z%C3%BCrich&filter=%E6%9D%B1%E4%BA%AC+%2B+50%25&order=PO+42",
    expression: `const p=input.input;return {result_markdown:sk.url.build(p.base,{query:p.query})};`,
    async consumer(proof) {
      const parsed = new URL(proof.result_markdown);
      assert.equal(parsed.origin + parsed.pathname, "https://tracking.example.invalid/orders");
      assert.deepEqual([...parsed.searchParams.entries()], trackingQuery);
      return { parser: "independent Node URL", decodedQuery: [...parsed.searchParams.entries()], requested: false };
    },
  },
  {
    id: "retain-date-only-contract-renewal-through-leap-day",
    persona: "Contract administrator",
    title: "Publish the date-only contract renewal across leap day",
    input: { contract: "CT-29", start: "2024-02-28", days: 1 },
    expected: '{"contract":"CT-29","renewal":"2024-02-29","kind":"date"}',
    expression: `const p=input.input;const due=sk.date.parse(sk.date.add(p.start,p.days,"days"));return {result_markdown:JSON.stringify({contract:p.contract,renewal:due.value,kind:due.kind})};`,
  },
  {
    id: "prepare-escaped-html-customer-notification",
    persona: "Customer communications reviewer",
    title: "Open a safely escaped customer notification preview",
    input: { customer: customerName, order: 'PO "71"' },
    expected: '<p>Dear Müller &amp; &lt;b&gt;Partner&lt;/b&gt;, order PO &quot;71&quot; is ready.</p>',
    expression: `return {result_markdown:sk.template.render("<p>Dear {{customer}}, order {{order}} is ready.</p>",input.input)};`,
    async consumer(proof, browser) {
      const page = await browser.newPage();
      try {
        await page.setContent(proof.result_markdown);
        const text = await page.locator("p").textContent();
        const insertedElements = await page.locator("p *").count();
        assert.equal(text, `Dear ${customerName}, order PO "71" is ready.`);
        assert.equal(insertedElements, 0);
        return { renderer: "fresh Chromium preview", text, insertedElements, delivered: false };
      } finally {
        await page.close();
      }
    },
  },
  {
    id: "handoff-open-two-local-times-for-one-instant",
    persona: "Regional handoff coordinators",
    title: "Open two regional handoff dates for the same dispatch instant",
    input: { handoff, recipient: "Berlin", zone: "Europe/Berlin" },
    expected: '{"recipient":"Berlin","local":"2025-01-01T00:30+01:00"}',
    second: {
      input: { handoff, recipient: "New York", zone: "America/New_York" },
      expected: '{"recipient":"New York","local":"2024-12-31T18:30-05:00"}',
    },
    expression: `const p=input.input;return {result_markdown:JSON.stringify({recipient:p.recipient,local:sk.date.convertZone(p.handoff,p.zone)})};`,
    async consumer(proof, _browser, input) {
      const displayed = JSON.parse(proof.result_markdown);
      const instant = new Date(displayed.local).toISOString();
      assert.equal(instant, "2024-12-31T23:30:00.000Z");
      assert.equal(displayed.recipient, input.recipient);
      return { recipient: displayed.recipient, local: displayed.local, independentlyParsedInstant: instant };
    },
  },
];
