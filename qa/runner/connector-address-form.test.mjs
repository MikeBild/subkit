import { expect, test } from 'bun:test';
import { decide } from '../exploratory/operator-is-refused-plain-http-to-remote-address-in-cockpit/decide.mjs';

const accepted = [
  ['remote-web', 'http://api.example.test', 'http'],
  ['remote-mcp', 'http://mcp.example.test/mcp', 'mcp'],
  ['remote-web-https', 'https://api.example.test', 'http'],
  ['remote-mcp-https', 'https://mcp.example.test/mcp', 'mcp'],
  ['local-control', 'http://localhost:42229/none', 'http'],
];
function observation() {
  return {
    port: 42229,
    cases: [
      ...accepted.map(([id, address, driver]) => ({ id, address, message: null, step: 'signin', saved: 201,
        readback: { status: 200, base_url: address, driver } })),
      ...['web', 'mcp'].map(target => ({ id: 'invalid-' + target, address: 'ftp://invalid.example.test',
        message: 'Enter an address with http:// or https://.\n\nNothing was changed.', step: 'service' })),
    ],
    connectors_after: 5,
    stored: accepted.map(([, address]) => address),
  };
}
test('bug #1417: HTTP and HTTPS saves pass with exact independent readback', () => {
  expect(decide(observation()).status).toBe('passed');
});
for (const [id] of accepted) {
  for (const defect of ['refused', 'save failed', 'wrong address', 'wrong driver']) {
    test(`${id}: ${defect} fails the address journey`, () => {
      const observed = observation();
      const cell = observed.cases.find(c => c.id === id);
      if (defect === 'refused') cell.step = 'service';
      if (defect === 'save failed') cell.saved = 400;
      if (defect === 'wrong address') cell.readback.base_url = 'https://wrong.example.test';
      if (defect === 'wrong driver') cell.readback.driver = 'wrong';
      expect(decide(observed).status).toBe('failed');
    });
  }
}
test('invalid address must show validation and leave storage unchanged', () => {
  const observed = observation();
  observed.cases.at(-1).message = null;
  expect(decide(observed).status).toBe('failed');
  const extra = observation();
  extra.stored.push('ftp://invalid.example.test');
  expect(decide(extra).status).toBe('failed');
});
