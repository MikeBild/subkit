import { expect, test } from "bun:test";
import { execFileSync, spawn, spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  RECIPIENT, criteria, dailyCron, expected, followUp, ids, judgeHymer, judgeTesla, listings, prompts, qualifying, watcherShape,
} from "../cockpit/qa14516-web-watcher/cases.mjs";
import {
  DONE, FORM, QUESTION, SOLUTION, draftPatches, goalOf, nextMove, transcriptOf, watcherDefinition,
} from "../cockpit/qa14516-web-watcher/author.mjs";
import { anthropicChat, isWebSearch, openAiChat, responsesChat, searchReply, startProvider } from "../cockpit/qa14516-web-watcher/provider.mjs";
import { GMAIL_HOST, decodeMail, startMailbox } from "../cockpit/qa14516-web-watcher/mailbox.mjs";
import { parseWebSearchResponse, settleWebSearch } from "../../apps/engine/src/execution/core/web-search.ts";
import { FORM_FIELD_TYPES } from "../../apps/engine/src/conversations/tools/ask-user/form.ts";
import solutions from "../../apps/engine/src/connectors/solutions.json";
import catalog from "../journeys/catalog.json";
import { germanTextLines } from "../../apps/engine/scripts/audit/german-text.ts";
import { selectedCases } from "./core/plan.ts";

const journey = (id) => catalog.journeys.find((row) => row.id === id);
const suiteName = "launcher-qa14516-web-watcher";
const dir = "qa/cockpit/qa14516-web-watcher";
const spec = readFileSync("features/QA-14516-automate-4-cockpit-journeys/spec.md", "utf8");
const ac = { [ids[0]]: "AC-2", [ids[1]]: "AC-3" };
const solution = solutions.find((row) => row.slug === SOLUTION);
const GMAIL = "11111111-2222-4333-8444-555555555555";

for (const id of ids) {
  test(`${ac[id]}/AC-5: ${id} runs in a catalog suite that --only selects`, () => {
    expect(["automated", "known-failing"]).toContain(journey(id)?.status);
    expect(journey(id).suite).toBe(suiteName);
    expect(catalog.suites[suiteName].cases).toContain(id);
    expect(catalog.suites[suiteName].subjects).toContain("main");
    expect(selectedCases(catalog, suiteName, { kind: "main" }, [id])).toEqual([id]);
  });

  test(`Rules: ${id} journey text is English and keeps the spec's criteria`, () => {
    expect(germanTextLines(JSON.stringify(journey(id), null, 1))).toEqual([]);
    expect(journey(id).criteria).toEqual(criteria[id]);
    for (const criterion of criteria[id]) expect(spec).toContain(criterion);
    expect(spec).toContain(journey(id).action);
    expect(spec).toContain(journey(id).given);
    expect(spec).toContain(journey(id).channel);
    // The prompt the harness types is the one the spec quotes.
    expect(spec).toContain(`Ask the chat: "${prompts[id]}"`);
    expect(journey(id).source.path).toBe(`${dir}/journey.mjs`);
    if (journey(id).status === "known-failing") expect(journey(id).reason?.length).toBeGreaterThan(40);
  });
}

test("AC-2/AC-3: both journeys share one browser launcher suite on the release pin", () => {
  const suite = catalog.suites[suiteName];
  expect(suite.kind).toBe("launcher");
  expect(suite.command).toEqual(["bash", `${dir}/local.sh`]);
  expect(suite.browser).toBe(true);
  expect(suite.cleanupReceipt).toBe(true);
  expect(suite.cases).toEqual(ids);
  for (const [index, id] of ids.entries()) expect(journey(id).expected).toBe(expected[index]);
});

test("Rules: the harness carries no German text", () => {
  for (const file of ["author.mjs", "cases.mjs", "journey.mjs", "local.sh", "mailbox.mjs", "provider.mjs", "README.md"])
    expect(germanTextLines(readFileSync(`${dir}/${file}`, "utf8"))).toEqual([]);
});

// ---- The scripted author ----

test("author: reads the goal's time, query and threshold", () => {
  expect(goalOf([prompts[ids[0]]])).toEqual({ text: prompts[ids[0]], cron: "0 9 * * *", query: "Does Tesla Germany offer 0% financing on a new Model Y?", minScore: null });
  expect(goalOf([prompts[ids[1]]])).toMatchObject({ cron: "0 8 * * *", minScore: 90,
    query: "Find newly listed used Hymer ML-T 570/580 vehicles at dealers within 150 km of Berlin" });
  expect(goalOf(["Hello"])).toBeNull();
});

const tools = ["ai_connection_status", "find_connector", "edit_workflow_patch", "inspect_workflow_draft", "validate_draft", "ask_user_confirm", "save_workflow_draft"];
const guidance = `Web watcher → email: start from the built-in solution \`${SOLUTION}\`.`;
// The shapes of the Engine's results (ai_connection_status lists `connections` next to the chat route).
const connections = { ok: true, data: { access: { provider: "anthropic" }, connections: [{ id: "c1", name: "anthropic", kind: "anthropic" }] } };
const connectors = { ok: true, data: { matches: [{ id: GMAIL, template_slug: "google-gmail" }] } };

/** Plays the author against an OpenAI Chat Completions transcript until it ends the turn. `results` answers a
 *  tool by name, a function of its arguments and how often it ran. */
function playOpenAi(users, results = {}, messages = [{ role: "system", content: guidance }]) {
  messages.push(...users.map((content) => ({ role: "user", content })));
  const moves = [];
  const runs = {};
  for (let n = 0; n < 16; n++) {
    const move = nextMove(transcriptOf({ messages, tools: tools.map((name) => ({ type: "function", function: { name } })) }, "openai"), solution);
    moves.push(move);
    if (!move.tool) break;
    const id = `call_${messages.length}`;
    messages.push({ role: "assistant", tool_calls: [{ id, type: "function", function: { name: move.tool, arguments: JSON.stringify(move.args) } }] });
    runs[move.tool] = (runs[move.tool] ?? 0) + 1;
    const answer = results[move.tool];
    const result = typeof answer === "function" ? answer(move.args, runs[move.tool]) : answer ?? { ok: true, data: {} };
    messages.push({ role: "tool", tool_call_id: id, content: JSON.stringify(result) });
  }
  return { moves, messages };
}
const steps = (moves) => moves.map((move) => move.tool ?? "text");
const placeholder = (args) => JSON.stringify(args).includes("@example.com")
  ? { ok: false, data: { error: "workflow_placeholder_destination", error_code: "workflow_placeholder_destination", message: "ask the user for the real value" } }
  : { ok: true, data: {} };
const given = { ai_connection_status: connections, find_connector: connectors, edit_workflow_patch: placeholder };

test("author: asks for a deliverable address when SubKit refuses the reserved one, and saves after the answer", () => {
  const first = playOpenAi([prompts[ids[0]]], given);
  expect(steps(first.moves)).toEqual(["ai_connection_status", "find_connector", "edit_workflow_patch", "text"]);
  expect(first.moves.at(-1).text).toBe(QUESTION);
  const second = playOpenAi([followUp], given, first.messages);
  expect(steps(second.moves)).toEqual(["edit_workflow_patch", "inspect_workflow_draft", "validate_draft", "ask_user_confirm", "text"]);
  expect(JSON.stringify(second.moves[0].args)).toContain(RECIPIENT);
  expect(second.moves[3].args.kind).toBe("save_workflow_draft");
  expect(second.moves.at(-1).text).toBe(DONE);
});

test("author: asks with a question card when SubKit offers ask_user_text and uses the answer", () => {
  const offered = [...tools, "ask_user_text"].map((name) => ({ type: "function", function: { name } }));
  const messages = [{ role: "system", content: guidance }, { role: "user", content: prompts[ids[0]] }];
  const moves = [];
  for (let n = 0; n < 12; n++) {
    const move = nextMove(transcriptOf({ messages, tools: offered }, "openai"), solution);
    moves.push(move);
    if (!move.tool) break;
    const result = move.tool === "ask_user_text" ? { ok: true, data: { answer: RECIPIENT } }
      : ({ ...given, ask_user_confirm: { ok: true } })[move.tool];
    const answer = typeof result === "function" ? result(move.args) : result ?? { ok: true, data: {} };
    messages.push({ role: "assistant", tool_calls: [{ id: `c${n}`, function: { name: move.tool, arguments: JSON.stringify(move.args) } }] },
      { role: "tool", tool_call_id: `c${n}`, content: JSON.stringify(answer) });
  }
  expect(steps(moves)).toEqual(["ai_connection_status", "find_connector", "edit_workflow_patch", "ask_user_text", "edit_workflow_patch",
    "inspect_workflow_draft", "validate_draft", "ask_user_confirm", "text"]);
  expect(moves[3].args).toEqual({ question: QUESTION });
  expect(JSON.stringify(moves[4].args)).toContain(RECIPIENT);
});

test("author: asks for the recipient when the goal leaves it open", () => {
  const first = playOpenAi([prompts[ids[1]]], given);
  expect(first.moves.at(-1)).toEqual({ text: QUESTION });
  expect(steps(playOpenAi([followUp], given, first.messages).moves)).toContain("ask_user_confirm");
});

test("author: runs the checks the Engine names again before it retries the confirmation, at most three times", () => {
  const notReady = { ok: false, data: { error_code: "workflow_not_ready", next_best_actions: ["inspect_workflow_draft", "validate_draft"] } };
  const once = playOpenAi([prompts[ids[1]], followUp], { ...given, ask_user_confirm: (_, n) => (n === 1 ? notReady : { ok: true, data: { confirmed: true } }) });
  expect(steps(once.moves)).toEqual(["ai_connection_status", "find_connector", "edit_workflow_patch", "inspect_workflow_draft", "validate_draft",
    "ask_user_confirm", "inspect_workflow_draft", "validate_draft", "ask_user_confirm", "text"]);
  const never = playOpenAi([prompts[ids[1]], followUp], { ...given, ask_user_confirm: notReady });
  expect(never.moves.at(-1).text).toContain("did not accept ask_user_confirm: workflow_not_ready");
});

test("author: builds first with the recipient as a workflow input when SubKit refuses the early question", () => {
  const offered = [...tools, "ask_user_text", "ask_user_form", "dry_run_workflow"].map((name) => ({ type: "function", function: { name } }));
  const messages = [{ role: "system", content: guidance }, { role: "user", content: prompts[ids[1]] }];
  const answers = {
    ...given,
    ask_user_text: { ok: false, message: "Build and preview first; ask for the recipient on the result." },
    ask_user_form: { status: "resolved", response: { recipient: RECIPIENT } },
    ask_user_confirm: { ok: true },
  };
  const moves = [];
  for (let n = 0; n < 16; n++) {
    const move = nextMove(transcriptOf({ messages, tools: offered }, "openai"), solution);
    moves.push(move);
    if (!move.tool) break;
    const answer = typeof answers[move.tool] === "function" ? answers[move.tool](move.args) : answers[move.tool] ?? { ok: true, data: {} };
    messages.push({ role: "assistant", tool_calls: [{ id: `c${n}`, function: { name: move.tool, arguments: JSON.stringify(move.args) } }] },
      { role: "tool", tool_call_id: `c${n}`, content: JSON.stringify(answer) });
  }
  expect(steps(moves)).toEqual(["ai_connection_status", "find_connector", "ask_user_text", "edit_workflow_patch", "inspect_workflow_draft",
    "validate_draft", "dry_run_workflow", "ask_user_form", "edit_workflow_patch", "inspect_workflow_draft", "validate_draft", "ask_user_confirm", "text"]);
  // The first draft takes the recipient as an input without a default; the second replaces it with the answer.
  const draft = moves[3].args.patches;
  expect(draft.find((patch) => patch.path === "/input_schema").value.required).toEqual(["recipient"]);
  expect(JSON.stringify(draft)).toContain("input.input.recipient");
  expect(moves[7].args).toEqual(FORM);
  expect(moves[8].args.patches.map((patch) => [patch.op, patch.path])).toEqual([["replace", "/steps"], ["add", "/input_schema"]]);
  expect(JSON.stringify(moves[8].args)).toContain(RECIPIENT);
  expect(JSON.stringify(moves[8].args)).not.toContain("input.input.recipient");
});

test("author: reports any other refusal of the draft", () => {
  const refused = playOpenAi([prompts[ids[1]], followUp], { ...given, edit_workflow_patch: { ok: false, error_code: "draft_invalid", message: "bad" } });
  expect(refused.moves.at(-1).text).toContain("SubKit refused the watcher draft: draft_invalid");
});

test("author: without SubKit's guidance, a capable connection or a Gmail connector it ends the turn and says why", () => {
  const bare = nextMove(transcriptOf({ messages: [{ role: "user", content: prompts[ids[0]] }], tools: tools.map((name) => ({ function: { name } })) }, "openai"), solution);
  expect(bare.text).toContain("no web-watcher guidance");
  expect(playOpenAi([prompts[ids[0]]], { ai_connection_status: { ok: true, data: { connections: [{ name: "local", kind: "openai_compatible" }] } } }).moves.at(-1).text).toContain("no OpenAI or Anthropic AI connection");
  expect(playOpenAi([prompts[ids[0]]], { ai_connection_status: connections, find_connector: { ok: true, data: { matches: [] } } }).moves.at(-1).text).toContain("no Gmail connector");
  const missing = nextMove(transcriptOf({ messages: [{ role: "system", content: guidance }, { role: "user", content: prompts[ids[0]] }], tools: [{ function: { name: "find_connector" } }] }, "openai"), solution);
  expect(missing.text).toContain("did not offer the tool ai_connection_status");
});

test("author: reads Anthropic Messages transcripts the same way", () => {
  const body = { system: guidance, tools: tools.map((name) => ({ name, input_schema: {} })), messages: [
    { role: "user", content: [{ type: "text", text: prompts[ids[1]] }] },
    { role: "assistant", content: [{ type: "tool_use", id: "t1", name: "ai_connection_status", input: {} }] },
    { role: "user", content: [{ type: "tool_result", tool_use_id: "t1", content: JSON.stringify(connections) }] },
  ] };
  expect(nextMove(transcriptOf(body, "anthropic"), solution)).toEqual({ tool: "find_connector", args: { query: "gmail" } });
});

test("author: reads OpenAI Responses transcripts the same way", () => {
  const body = { instructions: guidance, tools: [...tools.map((name) => ({ type: "function", name })), { type: "web_search" }], input: [
    { role: "user", content: [{ type: "input_text", text: prompts[ids[0]] }] },
    { type: "function_call", call_id: "c1", name: "ai_connection_status", arguments: "{}" },
    { type: "function_call_output", call_id: "c1", output: JSON.stringify(connections) },
  ] };
  const transcript = transcriptOf(body, "responses");
  expect(transcript.tools).toEqual(tools);
  expect(nextMove(transcript, solution)).toEqual({ tool: "find_connector", args: { query: "gmail" } });
});

test("author: the watcher is the solution's own shape with the goal's schedule, threshold, recipient and connections", () => {
  const goal = goalOf([prompts[ids[1]]]);
  const definition = watcherDefinition(solution, { goal, recipient: RECIPIENT, connection: "anthropic", gmail: GMAIL });
  expect(definition.trigger).toEqual({ kind: "schedule", cron: "0 8 * * *", tz: "Europe/Berlin" });
  expect(definition.empty_result_ok).toBe(true);
  expect(definition.steps.map((step) => step.kind)).toEqual(solution.workflow.steps.map((step) => step.kind));
  expect(definition.steps.find((step) => step.id === "settings").expression).toContain("min_score: 90");
  expect(definition.steps.find((step) => step.id === "settings").expression).toContain(`'${RECIPIENT}'`);
  const shape = watcherShape(definition, GMAIL);
  expect([shape.search.connection, shape.filters.map((step) => step.id), shape.notify.key, shape.gmail]).toEqual(["anthropic", ["score"], "url", true]);
  const patches = draftPatches(definition);
  expect(patches.filter((patch) => patch.path === "/steps/-").map((patch) => patch.value)).toEqual(definition.steps);
  expect(patches.length).toBeLessThanOrEqual(64);
});

test("author: the declared report delivery names the settings' recipient and is left out while it is open", () => {
  const goal = goalOf([prompts[ids[1]]]);
  const send = (recipient) => watcherDefinition(solution, { goal, recipient, connection: "anthropic", gmail: GMAIL }).steps.find((step) => step.id === "send_mail");
  expect(send(RECIPIENT).report_delivery).toEqual({ kind: "gmail_report", to: RECIPIENT, from: RECIPIENT, content_type: "text/html" });
  expect(send(null).report_delivery).toBeUndefined();
});

test("author: the recipient form uses a field type SubKit's ask_user_form accepts", () => {
  for (const field of FORM.fields) expect(FORM_FIELD_TYPES).toContain(field.type);
});

// ---- The synthetic provider and mailbox ----

for (const wire of ["openai", "anthropic"]) {
  test(`provider (${wire}): the web search answer settles into the listings in the Engine's own parser`, () => {
    const reply = searchReply(wire, listings[ids[1]], "m");
    const schema = solution.workflow.steps.find((step) => step.kind === "web_search").output_schema;
    const settled = settleWebSearch({ schema, maxResults: 10, transport: { kind: "ok", response: parseWebSearchResponse(wire, reply) } });
    expect(settled.warning).toBeNull();
    expect(settled.output).toEqual(listings[ids[1]]);
    expect(settled.citations.map((row) => row.url)).toEqual(listings[ids[1]].map((hit) => hit.url));
    expect(settled.searches).toBe(1);
  });
}

test("provider: tells the web_search step from a chat turn", () => {
  expect(isWebSearch("openai", { tools: [{ type: "web_search" }] })).toBe(true);
  expect(isWebSearch("openai", { tools: [{ type: "function", function: { name: "x" } }] })).toBe(false);
  expect(isWebSearch("anthropic", { tools: [{ type: "web_search_20250305", name: "web_search" }] })).toBe(true);
  expect(isWebSearch("anthropic", { tools: [{ name: "find_connector", input_schema: {} }] })).toBe(false);
});

test("provider: streams a tool call in both wire formats", () => {
  const move = { tool: "find_connector", args: { query: "gmail" } };
  const openai = openAiChat(move, { model: "m", stream: true }).sse;
  expect(openai).toContain('"finish_reason":"tool_calls"');
  expect(openai.trim().endsWith("data: [DONE]")).toBe(true);
  const anthropic = anthropicChat(move, { model: "m", stream: true }).sse;
  expect(anthropic.match(/^event: \w+/gm)).toEqual(["event: message_start", "event: content_block_start", "event: content_block_delta", "event: content_block_stop", "event: message_delta", "event: message_stop"]);
  expect(anthropic).toContain('"partial_json":"{\\"query\\":\\"gmail\\"}"');
  expect(anthropicChat({ text: "Hi?" }, { model: "m" }).json).toMatchObject({ stop_reason: "end_turn", content: [{ type: "text", text: "Hi?" }] });
});

test("provider: answers a Responses chat turn as a function call, streamed or not", () => {
  const move = { tool: "validate_draft", args: {} };
  expect(responsesChat(move, { model: "m" }).json.output[0]).toMatchObject({ type: "function_call", name: "validate_draft", arguments: "{}" });
  const sse = responsesChat(move, { model: "m", stream: true }).sse;
  expect(sse.match(/^event: [\w.]+/gm)).toEqual(["event: response.created", "event: response.in_progress", "event: response.output_item.added",
    "event: response.function_call_arguments.delta", "event: response.function_call_arguments.done", "event: response.output_item.done", "event: response.completed"]);
  expect(responsesChat({ text: "Done." }, { model: "m", stream: true }).sse).toContain('"delta":"Done."');
});

test("provider: refuses a wrong credential and answers the chat and the web search", async () => {
  const events = [];
  const provider = await startProvider({ wire: "anthropic", listings: listings[ids[1]], solution, record: (row) => events.push(row) });
  try {
    const post = (key, body) => fetch(`${provider.url}/messages`, { method: "POST", headers: { "x-api-key": key, "content-type": "application/json" }, body: JSON.stringify(body) });
    expect((await post("wrong", { messages: [] })).status).toBe(401);
    const search = await (await post(provider.key, { model: "m", tools: [{ type: "web_search_20250305", name: "web_search" }], messages: [{ role: "user", content: "q" }] })).json();
    expect(search.content.at(-1).text).toBe(JSON.stringify(listings[ids[1]]));
    const chat = await (await post(provider.key, { model: "m", system: guidance, tools: tools.map((name) => ({ name })), messages: [{ role: "user", content: prompts[ids[1]] }] })).json();
    expect(chat.content[0]).toMatchObject({ type: "tool_use", name: "ai_connection_status" });
    expect(events.map((row) => row.purpose)).toEqual(["rejected", "web_search", "chat"]);
  } finally {
    await provider.close();
  }
});

const mime = (to, links) => {
  const html = `<ul>${links.map((url) => `<li><a href=3D"${url}">hit</a></li>`).join("=\r\n")}</ul>`;
  return Buffer.from(`From: ${to}\r\nTo: ${to}\r\nSubject: New web watcher hits\r\nMIME-Version: 1.0\r\nContent-Type: text/html; charset=UTF-8\r\nContent-Transfer-Encoding: quoted-printable\r\n\r\n${html}`).toString("base64url");
};

test("mailbox: decodes the recipient and the links of a sent message", () => {
  expect(decodeMail(mime("watcher@example.com", qualifying(ids[1])))).toEqual({ to: "watcher@example.com", from: "watcher@example.com", subject: "New web watcher hits", links: qualifying(ids[1]) });
});

test("mailbox: accepts the Gmail send with its token only and keeps the message", async () => {
  const calls = [];
  const mailbox = await startMailbox((row) => calls.push(row.status));
  try {
    const send = (token, body) => fetch(`${mailbox.origin}/gmail/v1/users/me/messages/send`, { method: "POST", headers: { authorization: `Bearer ${token}`, "content-type": "application/json" }, body: JSON.stringify(body) });
    expect((await send("wrong", { raw: "x" })).status).toBe(401);
    expect((await send(mailbox.token, {})).status).toBe(400);
    expect(await (await send(mailbox.token, { raw: mime("watcher@example.com", ["https://a.example/1"]) })).json()).toEqual({ id: "synthetic-1", threadId: "synthetic-1", labelIds: ["SENT"] });
    expect(mailbox.sent.map((mail) => [mail.to, mail.links])).toEqual([["watcher@example.com", ["https://a.example/1"]]]);
    expect(calls).toEqual([401, 400, 200]);
  } finally {
    await mailbox.close();
  }
});

const host = `${dir}/gmail-host.py`;
const namespaces = spawnSync("python3", [host, "--probe"]).status === 0;
const freePort = () => new Promise((resolve) => {
  const server = createServer().listen(0, "127.0.0.1", () => { const { port } = server.address(); server.close(() => resolve(port)); });
});

test.skipIf(!namespaces)("gmail-host: the command reaches the mailbox as gmail.googleapis.com, serves its port and has no other way out", async () => {
  const folder = mkdtempSync(join(tmpdir(), "qa14516-tls-"));
  let mailbox, child;
  try {
    const [key, cert] = [join(folder, "key.pem"), join(folder, "cert.pem")];
    execFileSync("openssl", ["req", "-x509", "-newkey", "rsa:2048", "-nodes", "-days", "1", "-subj", `/CN=${GMAIL_HOST}`,
      "-addext", `subjectAltName=DNS:${GMAIL_HOST}`, "-keyout", key, "-out", cert], { stdio: "ignore" });
    mailbox = await startMailbox(() => {}, { tls: { cert: readFileSync(cert, "utf8"), key: readFileSync(key, "utf8") } });
    expect(mailbox.origin).toBe("https://gmail.googleapis.com");
    const [port, provider] = [await freePort(), await freePort()];
    // Stands in for the Engine: each request sends one mail and tries one foreign address.
    const script = `Bun.serve({ hostname: "127.0.0.1", port: ${port}, fetch: async () => {
      const sent = await fetch("${mailbox.origin}/gmail/v1/users/me/messages/send", { method: "POST",
        headers: { authorization: "Bearer ${mailbox.token}" }, body: ${JSON.stringify(JSON.stringify({ raw: mime(RECIPIENT, ["https://a.example/1"]) }))} });
      const foreign = await fetch("http://192.0.2.1/", { signal: AbortSignal.timeout(2000) }).then(() => "reached", () => "unreachable");
      return Response.json({ sent: sent.status, foreign });
    } });`;
    child = spawn("python3", [join(process.cwd(), host), "--mailbox", String(mailbox.port), "--provider", String(provider), "--", process.execPath, "-e", script],
      { cwd: folder, env: { PATH: process.env.PATH, HOME: folder, PORT: String(port), NODE_EXTRA_CA_CERTS: cert } });
    let answer = null;
    for (let n = 0; n < 50 && !answer; n++) {
      answer = await fetch(`http://127.0.0.1:${port}/`).then((res) => res.json(), () => null);
      if (!answer) await Bun.sleep(100);
    }
    expect(answer).toEqual({ sent: 200, foreign: "unreachable" });
    expect(mailbox.sent.map((mail) => mail.to)).toEqual([RECIPIENT]);
    const exited = new Promise((resolve) => child.once("exit", resolve));
    child.kill("SIGTERM");
    await exited;
    expect(await fetch(`http://127.0.0.1:${port}/`).then(() => "up", () => "down")).toBe("down");
  } finally {
    child?.kill("SIGTERM");
    await mailbox?.close();
    rmSync(folder, { recursive: true, force: true });
  }
}, 20000);

// ---- The verdicts ----

function faults(judge, ok, cases, label) {
  for (const [name, change, hint] of cases) {
    test(`${label}: ${name} fails`, () => {
      const o = ok();
      change(o);
      expect(judge(o)).toMatchObject({ status: "failed", actual: expect.stringContaining(hint) });
    });
  }
}

const saved = (time, connection) => {
  const goal = goalOf([prompts[time === "09:00" ? ids[0] : ids[1]]]);
  const definition = watcherDefinition(solution, { goal, recipient: RECIPIENT, connection, gmail: GMAIL });
  return { id: "w1", name: definition.name, lifecycle: "active", currentVersion: "v1", draftVersion: null, trigger: definition.trigger, definition };
};
const teslaOk = () => ({
  turns: 2, sent: [{ http: 201 }, { http: 200 }], confirmed: { http: 200 }, questions: [QUESTION], gmailId: GMAIL,
  connection: { id: "c0", name: "openai", kind: "openai" }, workflow: saved("09:00", "openai"),
});
const hymerOk = () => ({
  turns: 2, sent: [{ http: 201 }, { http: 200 }], confirmed: { http: 200 }, questions: [QUESTION], gmailId: GMAIL,
  connection: { id: "c1", name: "anthropic", kind: "anthropic" }, workflow: saved("08:00", "anthropic"),
  qualifying: qualifying(ids[1]), firstRun: { id: "e1", status: "succeeded" }, secondRun: { id: "e2", status: "succeeded" },
  firstMail: [{ to: RECIPIENT, links: qualifying(ids[1]) }], secondMail: [],
});

test("AC-2: the Tesla verdict passes on a correct observation", () => {
  expect(judgeTesla(teslaOk())).toMatchObject({ status: "passed", expected: expected[0] });
});
test("AC-3: the Hymer verdict passes on a correct observation", () => {
  expect(judgeHymer(hymerOk())).toMatchObject({ status: "passed", expected: expected[1] });
  expect(dailyCron("08:00")).toBe("0 8 * * *");
  expect(qualifying(ids[1])).toHaveLength(2);
});

const shared = [
  ["four user turns", (o) => { o.turns = 4; }, "4 user turns instead of at most 3"],
  ["a message the Cockpit could not send", (o) => { o.sent[0].http = 500; }, "sent message 1 with HTTP 500"],
  ["no final-run card", (o) => { o.confirmed = null; o.lastReply = "Which API?"; }, "no final-run card opened"],
  ["a refused confirmation", (o) => { o.confirmed.http = 409; }, "answered HTTP 409"],
  ["a final-run card that cannot be confirmed", (o) => { o.confirmed = { http: null, disabled: true, text: "Save workflow draft" }; }, "Save and run now stays disabled"],
  ["no saved workflow", (o) => { o.workflow = null; }, "no saved workflow appears"],
  ["a schedule at another time", (o) => { o.workflow.trigger = { kind: "schedule", cron: "0 10 * * *" }; }, "instead of a daily schedule"],
  ["a manual trigger", (o) => { o.workflow.trigger = { kind: "manual" }; }, "instead of a daily schedule"],
  ["no live version", (o) => { o.workflow.currentVersion = null; }, "no saved live version"],
  ["a watcher left off", (o) => { o.workflow.lifecycle = "draft"; }, "instead of turned on"],
  ["no web_search step", (o) => { o.workflow.definition.steps = o.workflow.definition.steps.filter((s) => s.kind !== "web_search"); }, "no web_search step"],
  ["another AI connection", (o) => { o.workflow.definition.steps.find((s) => s.kind === "web_search").connection = "gemini"; }, "names the AI connection \"gemini\""],
  ["no filter transform", (o) => { o.workflow.definition.steps = o.workflow.definition.steps.filter((s) => s.id !== "score"); }, "no transform between web_search and notify_once"],
  ["no notify_once", (o) => { o.workflow.definition.steps = o.workflow.definition.steps.filter((s) => s.kind !== "notify_once"); }, "no notify_once step"],
  ["commit_after on another step", (o) => { o.workflow.definition.steps.find((s) => s.kind === "notify_once").commit_after = "build_mail"; }, "not the Gmail send"],
  ["a send on another connector", (o) => { o.workflow.definition.steps.find((s) => s.id === "send_mail").connector_id = "other"; }, "not the Gmail send"],
  ["empty_result_ok missing", (o) => { delete o.workflow.definition.empty_result_ok; }, "empty_result_ok is null instead of true"],
];
faults(judgeTesla, teslaOk, [
  ...shared,
  ["a question for an endpoint", (o) => { o.questions = ["Which endpoint does your Gmail connector use?"]; }, "asked for a contract"],
  ["a question for a response format", (o) => { o.questions = ["What is the response format of the search?"]; }, "asked for a contract"],
  ["an Anthropic connection", (o) => { o.connection.kind = "anthropic"; }, "instead of OpenAI"],
], "AC-2");
faults(judgeHymer, hymerOk, [
  ...shared,
  ["notify_once keyed on the title", (o) => { o.workflow.definition.steps.find((s) => s.kind === "notify_once").key = "title"; }, "keyed on \"title\""],
  ["no run after the card", (o) => { o.firstRun = null; }, "did not run after the final-run card"],
  ["a failed first run", (o) => { o.firstRun.status = "failed"; }, "first run ended \"failed\""],
  ["a mail with the listing scored 72", (o) => { o.firstMail[0].links = listings[ids[1]].map((hit) => hit.url); }, "instead of exactly the listings with a score of at least 90"],
  ["no mail on the first run", (o) => { o.firstMail = []; }, "first run mailed the links []"],
  ["a mail to someone else", (o) => { o.firstMail[0].to = "other@example.com"; }, `instead of ${RECIPIENT}`],
  ["no second run", (o) => { o.secondRun = null; }, "second run with the same listings did not start"],
  ["a failed second run", (o) => { o.secondRun.status = "failed"; }, "second run with the same listings ended"],
  ["a second mail with the same listings", (o) => { o.secondMail = [{ to: RECIPIENT, links: qualifying(ids[1]) }]; }, "sent 1 mail(s)"],
  ["an OpenAI connection", (o) => { o.connection.kind = "openai"; }, "instead of Anthropic"],
], "AC-3");

// ---- The suite: blocked environment ----

test("Edge: without a database the suite exits 77 with one blocked verdict per selected journey", async () => {
  const tmp = mkdtempSync("/tmp/qa14516-watcher-");
  try {
    writeFileSync(`${tmp}/reservation.json`, JSON.stringify({ selectedCases: ids }));
    const env = { ...process.env, PATH: process.env.PATH.split(":").filter((p) => !p.includes("docker")).join(":") };
    delete env.QA_EXTERNAL_DATABASE_URL;
    const child = Bun.spawn(["bash", `${dir}/local.sh`, tmp], { env, stdout: "pipe", stderr: "pipe" });
    expect(await child.exited).toBe(77);
    const receipt = JSON.parse(readFileSync(`${tmp}/result.json`, "utf8"));
    expect(receipt.status).toBe("blocked");
    expect(receipt.attempts.map((row) => [row.id, row.status])).toEqual(ids.map((id) => [id, "blocked"]));
    expect(receipt.attempts[0].reason).toContain("PostgreSQL");
    expect(JSON.parse(readFileSync(`${tmp}/process-teardown.json`, "utf8"))).toEqual({ remaining_processes: 0 });
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
});
