// Pure verdict of the journey operator-connects-local-services-in-cockpit (QA-11 AC-1, web part).
// `observed` holds one entry per matrix cell, recorded by journey.mjs; `expectation` is the fixed
// table below (design.md, "Fixed table"), cited from apps/engine/src/http/reference/local-servers.en.md
// at the pinned commit. Rows are compared in order; the first deviating row decides `failed`.

export const MATRIX = [
  { host: 'localhost', signIn: 'none' },
  { host: 'localhost', signIn: 'key' },
  { host: '127.0.0.2', signIn: 'none' },
  { host: '127.0.0.2', signIn: 'key' },
  { host: '[::1]', signIn: 'none' },
  { host: '[::1]', signIn: 'key' },
];

// Path on the local service per sign-in; the service accepts only the matching credential.
export const FIXTURE_PATH = { none: 'none', key: 'bearer' };

// L50 "Leave the sign-in at “None”. That is the default for local addresses."
// L51 "Save. SubKit checks the connection"; L59 "Local services start without sign-in."
// L61 "SubKit sends the key as `Authorization: Bearer <key>`"
export const EXPECTATION = {
  preselected: 'none',
  saved: 201,
  test: { status: 200, ok: true },
  auth_type: { none: 'none', key: 'bearer' },
  presented: { none: 'none', key: 'bearer' },
  received_status: 200,
};

// The main expectation flipped (spec quality rule "Mutation check"): the key is expected to reach
// the local service without a Bearer header and the keyless connector to present one.
export const FLIPPED = { ...EXPECTATION, presented: { none: 'bearer', key: 'none' } };

export function addressOf(cell, port) {
  return `http://${cell.host}:${port}/${FIXTURE_PATH[cell.signIn]}`;
}

export function rowsFor(cell, seen, expectation, port) {
  const label = `${cell.host} ${cell.signIn}`;
  return [
    [`C-1 ${label} sign-in preselected`, expectation.preselected, seen.preselected],
    [`C-2 ${label} Cockpit saves the connector (POST /v1/connectors)`, expectation.saved, seen.saved],
    [`C-3 ${label} Cockpit "Test connection" succeeds`, expectation.test, seen.test],
    [`C-4 ${label} readback shows the stored config`,
      { status: 200, driver: 'http', base_url: addressOf(cell, port), auth_type: expectation.auth_type[cell.signIn] },
      seen.readback],
    [`C-5 ${label} local service received the request`,
      { received: true, presented: expectation.presented[cell.signIn], status: expectation.received_status },
      seen.received],
  ];
}

const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

// observed: { port, cells: [{ cell, preselected, saved, test, readback, received }] }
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
