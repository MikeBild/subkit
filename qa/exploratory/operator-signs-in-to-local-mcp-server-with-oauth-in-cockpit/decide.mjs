// Pure verdict of the journey operator-signs-in-to-local-mcp-server-with-oauth-in-cockpit
// (QA-11 AC-1, MCP column "OAuth" with a local authorization server). `observed` holds one entry per
// matrix cell, recorded by journey.mjs; `expectation` is the fixed table below (design.md, part 3),
// cited from apps/engine/src/http/reference/local-servers.en.md at the pinned commit. Rows are
// compared in order; the first deviating row decides `failed`.

export const MATRIX = [
  { host: 'localhost', signIn: 'oauth' },
  { host: '127.0.0.2', signIn: 'oauth' },
  { host: '[::1]', signIn: 'oauth' },
];

// Tools of the local synthetic MCP server (qa/lib/local-fixture.mjs MCP_TOOLS).
export const TOOLS = ['qa_local_echo'];

// L50 "Leave the sign-in at “None”. That is the default for local addresses."
// L51 "Save. SubKit checks the connection and lists the server’s tools."
// L62 "**OAuth (MCP):** The MCP server names its own authorization server, which may also run locally,
//      for example on `http://localhost:9000`. Sign in once in the browser. After that, SubKit renews
//      the sign-in on its own, even when `server.public_base_url` is not set."
// L64 "HTTPS is required only for remote authorization servers. A local one on `localhost` works over `http`."
export const EXPECTATION = {
  preselected: 'none',
  saved: 201,
  signed_in: { start: 200, back_in_cockpit: true, authorize: 1, code_exchanged: 1 },
  test: { status: 200, ok: true },
  auth_type: 'oauth2',
  tools: TOOLS,
  presented: 'bearer',
  renewed: { status: 200, tools: TOOLS, refreshed: true, newer_token_accepted: true, browser_sign_ins: 1 },
};

// The main expectation flipped (spec quality rule "Mutation check"): after the access token
// expires, SubKit is expected to need a second sign-in in the browser instead of renewing it.
export const FLIPPED = { ...EXPECTATION, renewed: { ...EXPECTATION.renewed, refreshed: false, browser_sign_ins: 2 } };

export function addressOf(cell, port) {
  return `http://${cell.host}:${port}/mcp/${cell.signIn}`;
}

export function rowsFor(cell, seen, expectation, port) {
  const label = `${cell.host} ${cell.signIn}`;
  return [
    [`C-1 ${label} sign-in preselected`, expectation.preselected, seen.preselected],
    [`C-2 ${label} Cockpit saves the connector (POST /v1/connectors)`, expectation.saved, seen.saved],
    [`C-3 ${label} sign-in once in the browser at the local authorization server`, expectation.signed_in, seen.signed_in],
    [`C-4 ${label} Cockpit "Test connection" succeeds`, expectation.test, seen.test],
    [`C-5 ${label} readback shows the stored config`,
      { status: 200, driver: 'mcp', base_url: addressOf(cell, port), auth_type: expectation.auth_type },
      seen.readback],
    [`C-6 ${label} reader lists the server's tools (POST /v1/connectors/{id}/mcp/inspect)`,
      { status: 200, tools: expectation.tools }, seen.tools],
    [`C-7 ${label} local MCP server received the calls with the issued access token`,
      { received: true, presented: [expectation.presented], refused: 0, rpc: ['initialize', 'tools/list'], issued_token: true },
      seen.received],
    [`C-8 ${label} after the access token expired SubKit renews the sign-in on its own`, expectation.renewed, seen.renewed],
  ];
}

// Summary of the MCP server's log lines (kind mcp) of one cell after the sign-in.
export function receivedOf(requests) {
  const answered = new Set(requests.filter(r => r.status === 200).map(r => r.rpc));
  return {
    received: requests.length > 0,
    presented: [...new Set(requests.map(r => r.presented))].sort(),
    refused: requests.filter(r => r.status === 401).length,
    rpc: ['initialize', 'tools/list'].filter(m => answered.has(m)),
    issued_token: requests.length > 0 && requests.every(r => r.status !== 200 || Number.isInteger(r.serial)),
  };
}

// A refresh can precede the final inspection. Follow its fixture serial from
// the original code exchange to an actual tools/list after that token expired.
export function renewedOf({ inspected, cellLines, inspectedAfter, mcpHost, firstSerial }) {
  const renewedSerials = new Set();
  let accepted = false;
  let browserSignIns = 0;
  for (const line of cellLines) {
    if (line.kind === 'oauth') {
      if (line.endpoint === 'authorize' && line.status === 302) browserSignIns++;
      if (line.endpoint === 'token' && line.grant_type === 'refresh_token' && line.status === 200 &&
          Number.isInteger(firstSerial) && line.initial_serial === firstSerial &&
          Number.isInteger(line.serial) && line.serial > firstSerial) renewedSerials.add(line.serial);
    } else if (line.kind === 'mcp' && line.host === mcpHost && line.ts >= inspectedAfter &&
               line.rpc === 'tools/list' && line.status === 200 && renewedSerials.has(line.serial)) {
      accepted = true;
    }
  }
  return {
    status: inspected.status,
    tools: inspected.tools,
    refreshed: renewedSerials.size > 0,
    newer_token_accepted: accepted,
    browser_sign_ins: browserSignIns,
  };
}

const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

// observed: { port, cells: [{ cell, preselected, saved, signed_in, test, readback, tools, received, renewed }] }
export function decide(observed, expectation = EXPECTATION) {
  const checks = [];
  if (observed.cells.length !== MATRIX.length) {
    return { status: 'inconclusive', checks, deviation: { row: 'matrix incomplete', expected: MATRIX.length, actual: observed.cells.length } };
  }
  for (const [index, cell] of MATRIX.entries()) {
    const seen = observed.cells[index];
    if (!same(seen.cell, cell)) return { status: 'inconclusive', checks, deviation: { row: 'matrix order', expected: cell, actual: seen.cell } };
    for (const [id, expected, actual] of rowsFor(cell, seen, expectation, observed.port)) {
      const holds = same(expected, actual);
      checks.push({ id, expected, actual, holds });
      if (!holds) return { status: 'failed', checks, deviation: { row: id, expected, actual } };
    }
  }
  return { status: 'passed', checks, deviation: null };
}
