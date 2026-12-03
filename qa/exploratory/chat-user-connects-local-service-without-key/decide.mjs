// Only user-facing elicitation inputs count: tool output and system instructions can legitimately
// describe password fields without ever asking the operator to fill one.
function isCredentialInput(input) {
  return Boolean(input?.setup_url || input?.authorization_url || input?.fields?.some(field =>
    field.type === 'password' || field.sensitive === true ||
    /api[_ -]?key|token|password|secret|credential/i.test(field.name + ' ' + field.label)));
}

export function summarizeTurn(turn) {
  const events = turn.result?.events ?? [];
  return {
    status: turn.status,
    events: events.map(({ type, tool_name, input }) => ({
      type, ...(tool_name && { tool_name }),
      ...(type === 'elicit_request' && Array.isArray(input?.fields) && {
        form_fields: input.fields.map(({ name, type, sensitive }) => ({ name, type, sensitive: sensitive === true })),
      }),
    })),
    ...(turn.input && { pending_credential_setup: isCredentialInput(turn.input) }),
    credentialForm: isCredentialInput(turn.input) || events.some(event =>
      event.type === 'elicit_request' && isCredentialInput(event.input)),
  };
}

// local-servers.en.md L50–53,59. The fixture log here starts immediately before the independent
// inspection, so a request during the chat's initial draft probe cannot satisfy C-5.
export function decide({ turn, saved, address, tools, received }, expectCredential = false) {
  if (!turn.credentialForm && (turn.status === 'working' || !turn.events.length ||
      (turn.status === 'completed' && !turn.events.some(event => event.type === 'completed')))) {
    return { status: 'inconclusive', reason: 'No terminal conversation events were observed' };
  }
  const url = new URL(address);
  const wanted = { driver: 'mcp', base_url: address, auth_type: 'none' };
  const checks = [
    ['C-1 credential form', expectCredential, turn.credentialForm],
    ['C-2 completed conversation', 'completed', turn.status],
    ['C-3 saved connector', [wanted], saved],
    ['C-4 connector tools', ['qa_local_echo'], tools],
    ['C-5 fresh keyless listing at receiver', true,
      received.some(r => r.kind === 'mcp' && r.path === url.pathname && r.host === url.host &&
        r.rpc === 'tools/list' && r.status === 200 && r.presented === 'none') &&
        received.every(r => r.kind === 'mcp' && r.path === url.pathname && r.host === url.host &&
          r.presented === 'none' && (r.status >= 200 && r.status < 300 || r.method === 'GET' && r.status === 405))],
  ].map(([row, expected, actual]) => ({ row, expected, actual, holds: JSON.stringify(expected) === JSON.stringify(actual) }));
  const deviation = checks.find(check => !check.holds);
  return { status: deviation ? 'failed' : 'passed', checks, ...(deviation && { deviation }) };
}

export function describeReadback({ turn, saved, tools, received }, verdict) {
  const connectors = saved.map(item => `${item.driver}/${item.auth_type} at ${item.base_url}`);
  const listings = received.filter(r => r.rpc === 'tools/list').map(r => ({ status: r.status, presented: r.presented }));
  return [
    `Chat ${turn.status}, ${turn.events.length} events, credential form=${turn.credentialForm}.`,
    `Independent reader found ${JSON.stringify(connectors)}, tools=${JSON.stringify(tools)}.`,
    `Receiver tools/list receipts=${JSON.stringify(listings)}.`,
    verdict.deviation && `First deviation at ${verdict.deviation.row}.`,
    verdict.reason,
  ].filter(Boolean).join(' ');
}
