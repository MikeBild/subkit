// Current form contract: issue #1417 and product decision dce8d27e5.
// The historical journey ID is retained for continuity; old run verdicts are unchanged.
export const MESSAGE = 'Enter an address with http:// or https://.';

export const CASES = [
  { id: 'remote-web', target: 'web', address: 'http://api.example.test', refused: false },
  { id: 'remote-mcp', target: 'mcp', address: 'http://mcp.example.test/mcp', refused: false },
  { id: 'remote-web-https', target: 'web', address: 'https://api.example.test', refused: false },
  { id: 'remote-mcp-https', target: 'mcp', address: 'https://mcp.example.test/mcp', refused: false },
  { id: 'invalid-web', target: 'web', address: 'ftp://invalid.example.test', refused: true },
  { id: 'invalid-mcp', target: 'mcp', address: 'ftp://invalid.example.test', refused: true },
  // Positive control: the same form accepts plain http to a local address.
  { id: 'local-control', target: 'web', address: 'http://localhost:PORT/none', refused: false },
];

// The Cockpit shows the message as its own line of the form's alert (the alert may add the generic
// line "Nothing was changed."); `shown` is true when one line equals MESSAGE exactly.
export function shows(alertText) {
  return typeof alertText === 'string' && alertText.split('\n').map(line => line.trim()).includes(MESSAGE);
}

export const EXPECTATION = {
  refused: { shown: true, step: 'service' },
  accepted: { shown: false, step: 'signin' },
  connectors_after: 5,
};

// Mutation check: valid addresses must not be refused.
export const FLIPPED = { ...EXPECTATION, accepted: EXPECTATION.refused };

const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

// observed: { cases: [{ id, message, step }], connectors_after }
export function decide(observed, expectation = EXPECTATION) {
  const checks = [];
  const row = (id, expected, actual) => {
    const holds = same(expected, actual);
    checks.push({ id, expected, actual, holds });
    return holds ? null : { status: 'failed', checks, deviation: { row: id, expected, actual } };
  };
  for (const testCase of CASES) {
    const seen = observed.cases.find(c => c.id === testCase.id);
    if (!seen) return { status: 'inconclusive', checks, deviation: { row: testCase.id, expected: 'observed', actual: null } };
    const failure = row(`R-1 ${testCase.id} ${testCase.address} Cockpit answer`,
      testCase.refused ? expectation.refused : expectation.accepted, { shown: testCase.refused ? shows(seen.message) : seen.message != null, step: seen.step });
    if (failure) return failure;
    if (!testCase.refused) {
      const address = testCase.address.replace('PORT', String(observed.port));
      const saved = row(`R-2 ${testCase.id} saved and independently read back`,
        { saved: 201, readback: { status: 200, base_url: address, driver: testCase.target === 'web' ? 'http' : 'mcp' } },
        { saved: seen.saved, readback: seen.readback });
      if (saved) return saved;
    }
  }
  // Independent reader must see exactly the five valid addresses, never invalid input.
  const failure = row('R-2 connectors stored afterwards (independent reader)', expectation.connectors_after, observed.connectors_after);
  if (failure) return failure;
  const stored = row('R-3 exact saved addresses', CASES.filter(c => !c.refused).map(c => c.address.replace('PORT', String(observed.port))).sort(), [...(observed.stored ?? [])].sort());
  if (stored) return stored;
  return { status: 'passed', checks, deviation: null };
}
