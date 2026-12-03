import { execFileSync } from 'node:child_process';

export const base = process.env.QA_BASE;
export const runtime = process.env.QA_RUNTIME;
export const adminKey = process.env.SUBKIT_API_KEY;

export async function http(path, expected, { key = adminKey, session, method = 'GET', body } = {}) {
  const options = {
    method,
    headers: {
      ...(key && !session ? { authorization: 'Bearer ' + key } : {}),
      ...(session?.csrf ? { 'x-subkit-csrf': session.csrf } : {}),
      ...(body === undefined ? {} : { 'content-type': 'application/json' }),
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  };
  let status;
  let result;
  if (session) {
    ({ status, result } = await session.page.evaluate(async ({ path, options }) => {
      const response = await fetch(path, {
        ...options, credentials: 'same-origin', signal: AbortSignal.timeout(30000),
      });
      return { status: response.status, result: await response.json().catch(() => null) };
    }, { path, options }));
  } else {
    const response = await fetch(base + path, { ...options, signal: AbortSignal.timeout(30000) });
    status = response.status;
    result = await response.json().catch(() => null);
  }
  if (![expected].flat().includes(status)) {
    const code = /^[a-z_]{1,64}$/.test(result?.code ?? '') ? result.code : undefined;
    const error = new Error('Unexpected HTTP status');
    error.diagnostic = { method, expected, status, code };
    throw error;
  }
  return result;
}

export function cli(args) {
  const stdout = execFileSync(runtime + '/subkit-linux-x64', [...args, '--json'], {
    env: { ...process.env, HOME: runtime + '/home', SUBKIT_ENGINE_URL: base, NO_UPDATE_CHECK: '1', NO_COLOR: '1' },
    stdio: ['ignore', 'pipe', 'pipe'],
    timeout: 30000,
  });
  return JSON.parse(stdout);
}

export async function mcpExecution(id) {
  let session;
  let protocol;
  async function rpc(method, params, id) {
    const response = await fetch(base + '/mcp', {
      method: 'POST',
      signal: AbortSignal.timeout(30000),
      headers: {
        authorization: 'Bearer ' + adminKey,
        'content-type': 'application/json',
        accept: 'application/json, text/event-stream',
        ...(session ? { 'mcp-session-id': session } : {}),
        ...(protocol ? { 'mcp-protocol-version': protocol } : {}),
      },
      body: JSON.stringify({ jsonrpc: '2.0', id, method, params }),
    });
    session ||= response.headers.get('mcp-session-id');
    if (response.status !== (id === undefined ? 202 : 200)) {
      const error = new Error('Unexpected MCP HTTP status');
      error.diagnostic = { method, status: response.status };
      throw error;
    }
    if (id === undefined) return;
    let message;
    if (response.headers.get('content-type')?.includes('text/event-stream')) {
      const reader = response.body.pipeThrough(new TextDecoderStream()).getReader();
      try {
        let buffer = '';
        while (!message) {
          const { value, done } = await reader.read();
          if (done) break;
          buffer += value;
          const events = buffer.split(/\r?\n\r?\n/);
          buffer = events.pop();
          for (const event of events) {
            const data = event.split(/\r?\n/).filter(line => line.startsWith('data:'));
            if (!data.length) continue;
            const candidate = JSON.parse(data.map(line => line.slice(5)).join('\n'));
            if (candidate.id === id) message = candidate;
          }
        }
      } finally {
        await reader.cancel();
      }
    } else {
      message = await response.json();
    }
    if (message?.id !== id || !message.result) throw new Error('Missing MCP result');
    return message.result;
  }
  const initialized = await rpc('initialize', {
    protocolVersion: '2025-03-26', capabilities: {},
    clientInfo: { name: 'subkit-personas', version: '1.0.0' },
  }, 1);
  protocol = initialized.protocolVersion;
  await rpc('notifications/initialized');
  const tools = await rpc('tools/list', {}, 2);
  if (!tools.tools.some(tool => tool.name === 'get_execution')) throw new Error('Missing MCP tool');
  const result = await rpc('tools/call', { name: 'get_execution', arguments: { id } }, 3);
  if (result.isError) throw new Error('MCP get_execution failed');
  return JSON.parse(result.content[0].text).execution;
}
