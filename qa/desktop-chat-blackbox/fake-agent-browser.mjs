// Fake agent-browser CLI of the desktop-chat-blackbox suite (QA-14476 journey 2). The real SubKit
// Desktop runner spawns its browser tool as `<cli> mcp call <tool> - --tools all` with the tool's
// arguments as JSON on stdin and reads one JSON line from stdout. This fake serves one synthetic
// checkout page and appends every call (tool and argument names, never values) to a JSONL log, so the
// journey can read back which browser actions reached the device.
//
//   node fake-agent-browser.mjs <state.json> mcp call <tool> - --tools all
// state.json: { version, log, url, title, snapshot }. The page's address changes with agent_browser_open.
import { appendFileSync, readFileSync, writeFileSync } from 'node:fs';

const [statePath, mcp, call, tool, source, toolsFlag, toolsValue] = process.argv.slice(2);
const state = JSON.parse(readFileSync(statePath, 'utf8'));

function answer(response, isError = false) {
  process.stdout.write(JSON.stringify({ _meta: { agentBrowserVersion: state.version }, isError,
    structuredContent: { response } }) + '\n');
}

if (mcp !== 'mcp' || call !== 'call' || source !== '-' || toolsFlag !== '--tools' || toolsValue !== 'all') {
  process.stdout.write(JSON.stringify({ error: { message: 'bad argv' } }) + '\n');
  process.exit(2);
}
let args = {};
try {
  args = JSON.parse(readFileSync(0, 'utf8') || '{}');
} catch { /* no arguments */ }
// The origin a page is opened at is logged, too (never a path, query or field value).
const originOf = url => { try { return new URL(String(url)).origin; } catch { return null; } };
appendFileSync(state.log, JSON.stringify({ at: new Date().toISOString(), tool, args: Object.keys(args).sort(),
  ...(tool === 'agent_browser_open' ? { origin: originOf(args.url) } : {}) }) + '\n');

const done = data => answer({ success: true, data, error: null, code: null });
if (tool === 'agent_browser_stream_disable') done({ streaming: false });
else if (tool === 'agent_browser_open') {
  writeFileSync(statePath, JSON.stringify({ ...state, url: String(args.url ?? state.url), opened: true }));
  done({ url: String(args.url ?? state.url) });
} else if (tool === 'agent_browser_get_url') done({ url: state.url });
else if (tool === 'agent_browser_get_title') done({ title: state.title });
else if (tool === 'agent_browser_snapshot') done({ snapshot: state.snapshot, origin: new URL(state.url).origin });
else if (tool === 'agent_browser_tab_list') done({ tabs: [
  { tabId: 't1', targetId: 'target-1', url: state.opened ? state.url : 'about:blank', active: true }] });
// Everything else (scripts, typing, clicking, filling) is not part of this page: it fails visibly.
else answer({ success: false, data: null, error: 'not supported by the QA fake browser: ' + tool, code: 'unsupported' }, true);
