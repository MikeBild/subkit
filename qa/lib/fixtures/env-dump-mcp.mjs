#!/usr/bin/env node
// Synthetic stdio MCP server for QA-10 (spec: "a stdio fixture `env-dump` script that prints its
// environment as an MCP tool result"). Newline-delimited JSON-RPC 2.0 on stdin/stdout.
// Tool `env_dump` answers with the NAMES of the variables the process received (never values),
// so an Engine secret can be shown absent without being copied into evidence.
// Second channel: on start it appends {pid, argv, env_names, started_at} to $QA_STDIO_MARKER
// (a file named by the connector's own env), independent of the Engine's answer.
import { appendFileSync } from 'node:fs';
import { createInterface } from 'node:readline';

export const envNames = env => Object.keys(env).sort();

const marker = process.env.QA_STDIO_MARKER ?? (process.argv[2] === '--start-journal' ? process.argv[3] : undefined);
if (marker) {
  appendFileSync(marker, JSON.stringify({ pid: process.pid, argv: process.argv.slice(2),
    env_names: envNames(process.env), started_at: new Date().toISOString() }) + '\n');
}
const send = message => process.stdout.write(JSON.stringify({ jsonrpc: '2.0', ...message }) + '\n');
const TOOL = { name: 'env_dump', title: 'Environment names', description: 'Lists the names of the environment variables this process received.',
  inputSchema: { type: 'object', properties: {}, additionalProperties: false }, annotations: { readOnlyHint: true, openWorldHint: false } };
createInterface({ input: process.stdin }).on('line', line => {
  let request;
  try { request = JSON.parse(line); } catch { return; }
  if (request.id === undefined) return;
  if (request.method === 'initialize') {
    send({ id: request.id, result: { protocolVersion: request.params?.protocolVersion ?? '2025-06-18',
      capabilities: { tools: {} }, serverInfo: { name: 'qa-env-dump', version: '1.0.0' } } });
  } else if (request.method === 'tools/list') {
    send({ id: request.id, result: { tools: [TOOL] } });
  } else if (request.method === 'tools/call' && request.params?.name === 'env_dump') {
    const names = envNames(process.env);
    send({ id: request.id, result: { content: [{ type: 'text', text: JSON.stringify({ pid: process.pid, env_names: names }) }],
      structuredContent: { pid: process.pid, env_names: names } } });
  } else if (request.method === 'ping') {
    send({ id: request.id, result: {} });
  } else {
    send({ id: request.id, error: { code: -32601, message: 'method not found' } });
  }
});
