import assert from 'node:assert/strict';

export class Client {
  constructor(base, persona, key, wire, requestTrace = undefined) { this.base = base; this.persona = persona; this.key = key; this.wire = wire; this.id = 0; this.requestTrace = requestTrace; }
  async rpc(method, params, notification = false) {
    const id = notification ? undefined : ++this.id;
    const started = performance.now();
    const requestTrace = this.requestTrace?.();
    const response = await fetch(this.base + '/mcp', {
      method: 'POST',
      headers: {
        ...(requestTrace ? { 'x-trace-id': requestTrace } : {}),
        Authorization: 'Bearer ' + this.key, 'Content-Type': 'application/json',
        Accept: 'application/json, text/event-stream',
        ...(this.session ? { 'Mcp-Session-Id': this.session } : {}),
        ...(this.protocol ? { 'MCP-Protocol-Version': this.protocol } : {}),
      },
      body: JSON.stringify({ jsonrpc: '2.0', id, method, params }),
      signal: AbortSignal.timeout(25000),
    });
    this.session ||= response.headers.get('mcp-session-id');
    const log = { persona: this.persona, method, http: response.status, id, tool: params?.name,
      traceId: requestTrace ?? response.headers.get('x-trace-id') ?? response.headers.get('traceparent')?.split('-')[1],
      observedAt: new Date().toISOString(),
      arguments: method === 'tools/call' && params.name !== 'confirm_tool_call' ? params.arguments : undefined,
      roundTripMs: Math.round(performance.now() - started) };
    this.wire.push(log);
    assert.equal(response.status, notification ? 202 : 200);
    if (notification) return;
    let envelope;
    if (response.headers.get('content-type')?.includes('text/event-stream')) {
      const reader = response.body.pipeThrough(new TextDecoderStream()).getReader();
      try {
        let buffer = '';
        while (!envelope) {
          const { value, done } = await reader.read();
          if (done) break;
          buffer += value;
          const messages = buffer.split(/\r?\n\r?\n/);
          buffer = messages.pop();
          for (const message of messages) {
            const rows = message.split(/\r?\n/).filter(row => row.startsWith('data:'));
            if (!rows.length) continue;
            const candidate = JSON.parse(rows.map(row => row.slice(5).trim()).join('\n'));
            if (candidate.id === id) envelope = candidate;
          }
        }
      } finally { await reader.cancel(); }
    } else envelope = await response.json();
    assert.equal(envelope?.id, id);
    assert.ok(!envelope.error, JSON.stringify(envelope.error));
    return envelope.result;
  }
  async initialize() {
    const initial = await this.rpc('initialize', {
      protocolVersion: '2025-03-26', capabilities: {},
      clientInfo: { name: 'subkit-qa-member-task', version: '1.0.0' },
    });
    this.protocol = initial.protocolVersion;
    await this.rpc('notifications/initialized', undefined, true);
    return initial;
  }
  async refresh() {
    const tools = [];
    let cursor;
    do {
      const page = await this.rpc('tools/list', cursor ? { cursor } : {});
      tools.push(...page.tools);
      cursor = page.nextCursor;
    } while (cursor);
    this.tools = tools;
    return tools;
  }
  async call(name, args, { includeProtocolStatus = false } = {}) {
    assert.ok(this.tools.some(tool => tool.name === name), name + ' is visible for ' + this.persona);
    const result = await this.rpc('tools/call', { name, arguments: args });

    const payload = result.structuredContent ??
      JSON.parse(result.content.find(item => item.type === 'text').text);
    if (includeProtocolStatus) return { ...payload, protocol_error: result.isError === true };
    if (result.isError || payload.status === 'needs_confirm' || 'ok' in payload) return payload;
    return { ok: true, data: payload };
  }
}
