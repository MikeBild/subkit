// Frozen historical replay only. The ordinary driver uses ../decide.mjs.
// Pure verdict of the journey operator-is-refused-plain-http-to-remote-address-in-cockpit (QA-11 AC-2).
// Expected values fixed before the run from the pinned commit 13.3.0:
//   apps/engine/src/http/reference/local-servers.en.md L36 "Both `http://` and `https://` work" (local
//   addresses only), L73 "For remote addresses, SubKit always verifies the certificate."
//   apps/cockpit/src/lib/i18n/create.ts L50-51 "create.connector.addressInvalid": the documented
//   Cockpit message below; apps/cockpit/src/lib/connector-address.ts L47-48 (remote + http refused).

export const MESSAGE = 'Enter an address with https://. A local server such as localhost also works with http://.';

export const CASES = [
  { id: 'remote-web', target: 'web', address: 'http://api.example.com', refused: true },
  { id: 'remote-mcp', target: 'mcp', address: 'http://mcp.example.com/mcp', refused: true },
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
  connectors_after: 1,
};

// Mutation check: the remote plain-http addresses are expected to be accepted.
export const FLIPPED = { ...EXPECTATION, refused: EXPECTATION.accepted };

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
      testCase.refused ? expectation.refused : expectation.accepted, { shown: shows(seen.message), step: seen.step });
    if (failure) return failure;
  }
  // Second channel: only the local control connector exists afterwards (reader key readback).
  const failure = row('R-2 connectors stored afterwards (independent reader)', expectation.connectors_after, observed.connectors_after);
  if (failure) return failure;
  return { status: 'passed', checks, deviation: null };
}
