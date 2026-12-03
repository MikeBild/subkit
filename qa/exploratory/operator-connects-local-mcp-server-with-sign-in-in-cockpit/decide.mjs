// Pure verdict of the journey operator-connects-local-mcp-server-with-sign-in-in-cockpit
// (QA-11 AC-1, MCP column: API key in a header you name). `observed` holds one entry per matrix
// cell, recorded by journey.mjs; `expectation` is the fixed table below (design.md, part 2), cited
// from apps/engine/src/http/reference/local-servers.en.md at the pinned commit. Rows are compared in
// order; the first deviating row decides `failed`.

export const HEADER_NAME = 'X-API-Key';

export const MATRIX = [
  { host: 'localhost', signIn: 'header' },
  { host: '127.0.0.2', signIn: 'header' },
  { host: '[::1]', signIn: 'header' },
];

// Tools of the local synthetic MCP server (qa/lib/local-fixture.mjs MCP_TOOLS).
export const TOOLS = ['qa_local_echo'];

// L50 "Leave the sign-in at “None”. That is the default for local addresses."
// L51 "Save. SubKit checks the connection and lists the server’s tools."
// L61 "SubKit sends the key as `Authorization: Bearer <key>` or in a header you name, for example `X-API-Key`."
export const EXPECTATION = {
  preselected: 'none',
  saved: 201,
  test: { status: 200, ok: true },
  auth_type: 'header',
  tools: TOOLS,
  presented: 'header',
};

// The main expectation flipped (spec quality rule "Mutation check"): the key is expected to reach
// the local MCP server as a Bearer token instead of in the named header.
export const FLIPPED = { ...EXPECTATION, presented: 'bearer' };

export function addressOf(cell, port) {
  return `http://${cell.host}:${port}/mcp/${cell.signIn}`;
}

export function rowsFor(cell, seen, expectation, port) {
  const label = `${cell.host} ${cell.signIn}`;
  return [
    [`C-1 ${label} sign-in preselected`, expectation.preselected, seen.preselected],
    [`C-2 ${label} Cockpit saves the connector (POST /v1/connectors)`, expectation.saved, seen.saved],
    [`C-3 ${label} Cockpit "Test connection" succeeds`, expectation.test, seen.test],
    [`C-4 ${label} readback shows the stored config`,
      { status: 200, driver: 'mcp', base_url: addressOf(cell, port), auth_type: expectation.auth_type },
      seen.readback],
    [`C-5 ${label} reader lists the server's tools (POST /v1/connectors/{id}/mcp/inspect)`,
      { status: 200, tools: expectation.tools }, seen.tools],
    [`C-6 ${label} local MCP server received the calls with the key in ${HEADER_NAME}`,
      { received: true, presented: [expectation.presented], refused: 0, rpc: ['initialize', 'tools/list'] },
      seen.received],
  ];
}

// Summary of the fixture's own log lines for one cell: which credential kinds arrived, how many
// calls it refused and which of the expected JSON-RPC methods it answered.
export function receivedOf(requests) {
  const answered = new Set(requests.filter(r => r.status === 200).map(r => r.rpc));
  return {
    received: requests.length > 0,
    presented: [...new Set(requests.map(r => r.presented))].sort(),
    refused: requests.filter(r => r.status === 401).length,
    rpc: ['initialize', 'tools/list'].filter(m => answered.has(m)),
  };
}

const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

// observed: { port, cells: [{ cell, preselected, saved, test, readback, tools, received }] }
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
