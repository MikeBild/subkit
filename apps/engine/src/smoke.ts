import { readEnv } from "./env.ts";
import { logger } from "./logging/logger.ts";

function pdfSmokeFixture(): Buffer {
  const stream = "BT /F1 24 Tf 72 720 Td (PDF smoke) Tj ET";
  const objects = [
    "1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n",
    "2 0 obj\n<< /Type /Pages /Kids [3 0 R] /Count 1 >>\nendobj\n",
    "3 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>\nendobj\n",
    `4 0 obj\n<< /Length ${stream.length} >>\nstream\n${stream}\nendstream\nendobj\n`,
    "5 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>\nendobj\n",
  ];
  const header = "%PDF-1.4\n%âãÏÓ\n";
  let body = "";
  let offset = Buffer.byteLength(header, "binary");
  const offsets = objects.map((object) => {
    const current = offset;
    body += object;
    offset += Buffer.byteLength(object, "binary");
    return current;
  });
  const xref = [
    `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`,
    ...offsets.map((current) => `${current.toString().padStart(10, "0")} 00000 n \n`),
  ].join("");
  return Buffer.from(
    `${header}${body}${xref}trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${Buffer.byteLength(header + body, "binary")}\n%%EOF\n`,
    "binary",
  );
}

export async function runSmoke(): Promise<void> {
  const node_env = readEnv("NODE_ENV") ?? "development";
  const port = Number(readEnv("PORT") ?? "3000");
  logger.info({
    module: "engine",
    action: "smoke.started",
    msg: "smoke mode: validating logger + audit + redaction",
    node_env,
    port,
  });

  logger.info({
    module: "engine",
    action: "redaction.test",
    msg: "this line contains a secret that must be redacted",
    headers: {
      authorization: "Bearer sk-live-ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789",
      cookie: "session=abc123",
    },
    body_preview: "token=wf_live_abcdef1234567890",
    note: "Bearer should be stripped inside this free-form string too",
  });

  logger.info({
    module: "engine",
    action: "redaction.test.done",
    msg: "redaction smoke line emitted",
  });

  const { runJs } = await import("./sandboxes/quickjs/runtime.ts");
  const js = await runJs({
    code: "return input.scope.v.data * 2;",
    input: { scope: { v: { data: 21 } }, input: null },
    limits: { wall_ms: 10_000 },
    clock: null,
  });
  if (js.output !== 42 || !js.stats.worker_pid || js.stats.worker_pid === process.pid) {
    logger.error({
      module: "engine",
      action: "smoke.quickjs_failed",
      msg: "QuickJS JS-transform sandbox did not execute in the compiled binary — WASM embed regressed",
      output: js.output,
    });
    process.exit(1);
  }
  logger.info({
    module: "engine",
    action: "smoke.quickjs_ok",
    msg: "QuickJS JS-transform sandbox executed in the compiled binary",
  });

  const helpers = await runJs({
    code: 'return sk.money.add("0.1", "0.2");',
    input: null,
    clock: null,
  });
  if (helpers.output !== "0.3") throw new Error("Embedded sandbox helpers failed");
  const { evaluate } = await import("./execution/jsonata-engine.ts");
  if ((await evaluate("$sum($input)", null, { input: [20, 22] })) !== 42)
    throw new Error("JSONata worker smoke failed");
  const { utils, write } = await import("xlsx");
  const workbook = utils.book_new();
  utils.book_append_sheet(workbook, utils.aoa_to_sheet([["amount"], [42]]), "Smoke");
  const { parseBinaryFile } = await import("./docs-ingestion/index.ts");
  const parsed = await parseBinaryFile(
    Buffer.from(write(workbook, { type: "buffer", bookType: "xlsx" })),
    "xlsx",
  );
  if (parsed.sheets.Smoke?.[0]?.amount !== 42) throw new Error("Parser worker smoke failed");

  const pdf = await parseBinaryFile(pdfSmokeFixture(), "pdf");
  if (pdf.format !== "pdf" || !pdf.text.includes("PDF smoke"))
    throw new Error("PDF parser smoke failed");

  const { embeddingsAvailable, embedTexts } = await import("./embeddings/local-runtime.ts");
  if (!(await embeddingsAvailable())) throw new Error("Local embedding runtime smoke failed");
  const embeddings = await embedTexts(["offline compiled engine embedding smoke"]);
  if (embeddings.length !== 1 || embeddings[0]?.length !== 384)
    throw new Error("Local embedding result smoke failed");

  logger.info({
    module: "engine",
    action: "smoke.completed",
    msg: "smoke mode: exit 0",
  });
}
