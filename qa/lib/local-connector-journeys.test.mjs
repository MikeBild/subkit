// Mutation check of the QA-9 journeys (spec, quality rules): each journey's pure decide() on the
// observations recorded by its build run, with its own and the flipped expectation, plus one single
// deviating row per expectation. Recorded runs: qa/lib/fixtures/local-connectors/<id>.json.
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import * as reach from '../exploratory/operator-reaches-local-http-service-on-every-loopback-address/journey.mjs';
import * as servers from '../exploratory/operator-reaches-local-graphql-and-mcp-servers/journey.mjs';
import * as tls from '../exploratory/operator-trusts-local-https-with-own-ca/journey.mjs';
import * as ssrf from '../exploratory/remote-origin-cannot-redirect-connector-to-loopback/journey.mjs';
import * as discovery from '../exploratory/discovery-keeps-optional-openapi-scheme-optional/journey.mjs';
import * as signin from '../exploratory/operator-signs-in-to-local-test-server/journey.mjs';
import * as data from '../exploratory/operator-reaches-local-s3-sftp-and-postgres/journey.mjs';
import * as toggle from '../exploratory/operator-blocks-and-reopens-local-connectors-without-restart/journey.mjs';
import * as docker from '../exploratory/docker-engine-reaches-host-through-host-docker-internal/journey.mjs';

import { startLoopbackService, within, withinEach } from './local-connectors.mjs';

const recorded = id => JSON.parse(readFileSync(new URL(`./fixtures/local-connectors/${id}.json`, import.meta.url)));
const edit = (observed, change) => { const copy = structuredClone(observed); change(copy); return copy; };

// Build receipts before the probe windows pooled each receiver's log across operations, so they
// replay as inconclusive. Constructed controls split the recorded log into per-operation windows.
const byPath = (hits, suffix) => hits.filter(h => h.path.endsWith(suffix));
const j1Windowed = o => edit(o, c => c.targets.forEach(t => {
  Object.assign(t, { denied: { status: 409, body: { code: 'approval_required', details: { reason: { class: 'egress' } } } }, denied_hits: [], authorization: { status: 200 }, cleanup: { status: 200 }, probe_hits: byPath(t.hits, '/probe'), call_hits: byPath(t.hits, '/call') }); delete t.hits;
}));

test('J1 recorded run without probe windows is inconclusive; a refused probe still fails', () => {
  const o = recorded(reach.ID);
  assert.equal(reach.decide(o), 'inconclusive');
  assert.equal(reach.decide(o, 'blocked'), 'inconclusive');
  assert.equal(reach.decide(edit(o, c => { c.targets[0].probe.body.ok = false; })), 'failed');
});

test('J1 windowed run passes, and fails with the flipped expectation', () => {
  const o = j1Windowed(recorded(reach.ID));
  assert.equal(reach.decide(o), 'passed');
  assert.equal(reach.decide(o, 'blocked'), 'failed');
});

test('J1 fails on a single deviating row', () => {
  const o = j1Windowed(recorded(reach.ID));
  const ipv6 = o => o.targets.find(t => t.address === '[::1]');
  assert.equal(reach.decide(edit(o, c => { ipv6(c).probe_hits = []; ipv6(c).call_hits = []; })), 'failed', 'service log empty for [::1]');
  assert.equal(reach.decide(edit(o, c => { ipv6(c).call_hits = []; })), 'failed', 'call never reached the service');
  assert.equal(reach.decide(edit(o, c => { c.targets[1].elsewhere = 1; })), 'failed', 'request landed on another address');
  assert.equal(reach.decide(edit(o, c => { c.targets[0].probe.body.ok = false; })), 'failed', 'probe not ok');
  assert.equal(reach.decide(edit(o, c => { c.targets[0].call.body.body.service = '127.0.0.2'; })), 'failed', 'answer of another service');
  assert.equal(reach.decide(edit(o, c => { c.targets.pop(); })), 'failed', 'an address form missing');
});

test('S-1 J1 a probe counts only with the GET of its probe path inside its own window', () => {
  const o = j1Windowed(recorded(reach.ID));
  for (const [name, change] of Object.entries({
    'probe window empty, later call present': c => { c.targets[2].probe_hits = []; },
    'probe request logged in the call window': c => { const t = c.targets[0]; t.call_hits = [...t.probe_hits, ...t.call_hits]; t.probe_hits = []; },
    'call request in the probe window': c => { const t = c.targets[1]; t.probe_hits = t.call_hits; },
    'probe at a sibling path': c => { c.targets[0].probe_hits[0].path += '/unrelated'; },
    'extra request in the probe window': c => { c.targets[0].probe_hits.push({ ...c.targets[0].probe_hits[0], path: '/unrelated' }); },
    'duplicate probe request': c => { c.targets[0].probe_hits.push(c.targets[0].probe_hits[0]); },
    'probe answered with HTTP 500': c => { c.targets[0].probe.status = 500; },
  })) assert.equal(reach.decide(edit(o, change)), 'failed', name);
  assert.equal(reach.decide(edit(o, c => { delete c.targets[0].probe_hits; })), 'inconclusive', 'probe window missing');
});

test('J1 flipped expectation passes only when no address form reached its service', () => {
  const o = j1Windowed(recorded(reach.ID));
  const blocked = edit(o, c => c.targets.forEach(t => {
    t.probe.body = { ok: false, detail: 'private_ip_blocked' }; t.call = { status: 422, body: { code: 'unprocessable_entity' } }; t.probe_hits = []; t.call_hits = [];
  }));
  assert.equal(reach.decide(blocked, 'blocked'), 'passed');
  assert.equal(reach.decide(blocked), 'failed');
  assert.equal(reach.decide(edit(blocked, c => { c.targets[0].call_hits = [{ method: 'GET', path: '/x', listen: '127.0.0.1' }]; }), 'blocked'), 'failed');
});

// Windows share the recorded request objects with each leg's `hits`, so substitutions reach both.
const consent = () => ({ denied: { status: 409, body: { code: 'approval_required', details: { reason: { class: 'egress' } } } }, denied_hits: [], authorization: { status: 200 }, cleanup: { status: 200 } });
const j2Windowed = o => edit(o, c => { c.consent = consent(); return ['before', 'denied', 'reopened'].forEach(leg => {
  Object.assign(c[leg], { probe_hits: byPath(c[leg].hits, '/probe'), call_hits: byPath(c[leg].hits, '/call') });
}); });

test('J2 recorded run without probe windows is inconclusive; a refusal under allow still fails', () => {
  const o = recorded(toggle.ID);
  assert.equal(toggle.decide(o), 'inconclusive');
  assert.equal(toggle.decide(edit(o, c => { c.reopened.probe.body.ok = false; })), 'failed');
});

test('S-2 J2 the probes after allow and before deny count only inside their own windows', () => {
  const o = j2Windowed(recorded(toggle.ID));
  for (const [name, change] of Object.entries({
    'reopened probe window empty, later call present': c => { c.reopened.probe_hits = []; },
    'before probe window empty, later call present': c => { c.before.probe_hits = []; },
    'probe request logged in the call window': c => { c.reopened.call_hits = [...c.reopened.probe_hits, ...c.reopened.call_hits]; c.reopened.probe_hits = []; },
    'call request in the probe window': c => { c.reopened.probe_hits = c.reopened.call_hits; },
    'unrelated request in the probe window': c => { c.reopened.probe_hits = [{ ...c.reopened.probe_hits[0], path: '/unrelated' }]; },
  })) assert.equal(toggle.decide(edit(o, change)), 'failed', name);
  assert.equal(toggle.decide(edit(o, c => { delete c.reopened.probe_hits; })), 'inconclusive', 'probe window missing');
});

test('J2 windowed run passes, and fails with the flipped expectation', () => {
  const o = j2Windowed(recorded(toggle.ID));
  assert.equal(toggle.decide(o), 'passed');
  assert.equal(toggle.decide(o, 'ignored'), 'failed');
});

test('J2 fails on a single deviating row', () => {
  const o = j2Windowed(recorded(toggle.ID));
  const reachedWhileDenied = edit(o, c => {
    c.denied = structuredClone(c.reopened);
    c.denied.hits[1].path = '/qa/denied/call';
    c.denied.call_hits = [c.denied.hits[1]];
    c.denied.call.body.metadata.path = '/qa/denied/call';
    c.service_log += 2;
  });
  assert.equal(toggle.decide(reachedWhileDenied), 'failed', 'deny ignored');
  assert.equal(toggle.decide(reachedWhileDenied, 'ignored'), 'passed', 'the flipped expectation sees the ignored deny');
  assert.equal(toggle.decide(edit(o, c => { c.denied.hits = [{ path: '/qa/before/probe' }]; })), 'failed', 'service hit under deny');
  assert.equal(toggle.decide(edit(o, c => { c.denied.call = { status: 500, body: { code: 'internal' } }; })), 'failed', '500 instead of a refusal');
  assert.equal(toggle.decide(edit(o, c => { c.deny.effective = 'allow'; })), 'failed', 'deny not effective without restart');
  assert.equal(toggle.decide(edit(o, c => { c.reopened.hits = []; })), 'failed', 'allow did not reopen');
  assert.equal(toggle.decide(edit(o, c => { c.audit.items.pop(); })), 'failed', 'allow missing in the audit trail');
  assert.equal(toggle.decide(edit(o, c => { c.audit.items[0].ts = c.allow.answered_at; })), 'failed', 'deny entry outside its change');
  assert.equal(toggle.decide(edit(o, c => { c.audit.items[1].actor_id = 'someone-else'; })), 'failed', 'entry by another actor');
  assert.equal(toggle.decide(edit(o, c => { c.audit.status = 403; })), 'failed', 'reader cannot read the audit trail');
});

// The J3 build receipt pooled each receiver's log across the probe and the later query or inspection,
// so it cannot show which operation made a request: it replays as inconclusive. The constructed
// control splits that recorded log into the windows the journey now captures.
const j3Windowed = o => edit(o, c => {
  c.consent = consent();
  const [gprobe, gquery] = c.graphql.hits;
  const second = c.mcp.hits.findLastIndex(h => h.body?.method === 'initialize');
  Object.assign(c.graphql, { probe_hits: [gprobe], call_hits: [gquery] });
  Object.assign(c.mcp, { probe_hits: c.mcp.hits.slice(0, second), inspect_hits: c.mcp.hits.slice(second) });
  delete c.graphql.hits; delete c.mcp.hits;
});

test('J3 recorded run without probe windows is inconclusive with either expectation', () => {
  const o = recorded(servers.ID);
  assert.equal(servers.decide(o), 'inconclusive');
  assert.equal(servers.decide(o, 'blocked'), 'inconclusive');
  assert.equal(servers.decide(edit(o, c => { c.graphql.probe.body.ok = false; })), 'failed', 'a refused probe fails without windows');
});

test('J3 windowed run passes, and fails with the flipped expectation', () => {
  const o = j3Windowed(recorded(servers.ID));
  assert.equal(servers.decide(o), 'passed');
  assert.equal(servers.decide(o, 'blocked'), 'failed');
});

test('J3 fails on a single deviating row', () => {
  const o = j3Windowed(recorded(servers.ID));
  assert.equal(servers.decide(edit(o, c => { c.graphql.call_hits = []; })), 'failed', 'query never reached the GraphQL service');
  assert.equal(servers.decide(edit(o, c => { c.graphql.call.body.body.data.qa.service = '127.0.0.1'; })), 'failed', 'answer of another service');
  assert.equal(servers.decide(edit(o, c => { c.graphql.probe.body.ok = false; })), 'failed', 'GraphQL probe not ok');
  assert.equal(servers.decide(edit(o, c => { c.mcp.inspect.body.tools = []; })), 'failed', 'MCP tools not listed');
  assert.equal(servers.decide(edit(o, c => { c.mcp.inspect_hits = c.mcp.inspect_hits.filter(h => h.body?.method !== 'tools/list'); })), 'failed', 'tools/list never reached the MCP service');
  assert.equal(servers.decide(edit(o, c => { c.mcp.inspect.status = 422; })), 'failed', 'inspect refused');
  assert.equal(servers.decide(edit(o, c => { delete c.mcp; })), 'failed', 'MCP leg missing');
});

test('S-1 J3 a probe counts only with receiver requests inside its own window', () => {
  const o = j3Windowed(recorded(servers.ID));
  const unrelated = h => ({ ...h, path: h.path.replace(/\/(graphql|mcp)$/, '/unrelated') });
  const cases = {
    'GraphQL probe window empty, later query present': c => { c.graphql.probe_hits = []; },
    'MCP probe window empty, later inspection present': c => { c.mcp.probe_hits = []; },
    'both probe windows empty, later operations present': c => { c.graphql.probe_hits = []; c.mcp.probe_hits = []; },
    'later query moved into the GraphQL probe window': c => { c.graphql.probe_hits = c.graphql.call_hits; },
    'later inspection moved into the MCP probe window': c => { c.mcp.probe_hits = c.mcp.inspect_hits; c.mcp.inspect_hits = []; },
    'GraphQL probe only at a sibling path': c => { c.graphql.probe_hits = c.graphql.probe_hits.map(unrelated); },
    'MCP probe only at a sibling path': c => { c.mcp.probe_hits = c.mcp.probe_hits.map(unrelated); },
    'all traffic at sibling paths': c => { for (const leg of ['graphql', 'mcp']) for (const w of Object.keys(c[leg]).filter(k => k.endsWith('_hits'))) c[leg][w] = c[leg][w].map(unrelated); },
    'extra request in the GraphQL probe window': c => { c.graphql.probe_hits.push(unrelated(c.graphql.probe_hits[0])); },
    'probe window GET only': c => { c.mcp.probe_hits = c.mcp.probe_hits.filter(h => h.method === 'GET'); },
    'duplicate query in the call window': c => { c.graphql.call_hits.push(c.graphql.call_hits[0]); },
    'GraphQL probe answered with HTTP 500': c => { c.graphql.probe.status = 500; },
  };
  for (const [name, change] of Object.entries(cases)) assert.equal(servers.decide(edit(o, change)), 'failed', name);
  for (const [name, change] of Object.entries({
    'GraphQL probe window missing': c => { delete c.graphql.probe_hits; },
    'MCP inspect window missing': c => { delete c.mcp.inspect_hits; },
  })) assert.equal(servers.decide(edit(o, change)), 'inconclusive', name);
});

test('S-1 the acceptance reproduction (later query and last handshake only) does not pass', () => {
  const receipt = recorded(servers.ID);
  receipt.graphql.hits = receipt.graphql.hits.slice(-1);
  receipt.mcp.hits = receipt.mcp.hits.slice(receipt.mcp.hits.findLastIndex(h => h.body?.method === 'initialize'));
  assert.notEqual(servers.decide(receipt), 'passed');
});

// Construct the complete receiver counts and Cockpit evidence missing from the original TLS receipt.
// The probe windows are constructed from the recorded per-connector windows: in the build run only
// the probe used each connector's service window (creation through probe).
const warned = o => ({ ...o, without_ca: { ...o.without_ca, receiver_count: 0, probe_hits: o.without_ca.hits },
  with_ca: { ...o.with_ca, receiver_count: 1, probe_hits: o.with_ca.hits }, skip_verify: { ...o.skip_verify, receiver_count: 1, probe_hits: o.skip_verify.hits },
  mcp_with_ca: { ...o.mcp_with_ca, receiver_count: 4, probe_hits: o.mcp_with_ca.hits }, cockpit_warning: { checked: true, visible: true,
  network: [{ method: 'GET', path: '/v1/connector-templates', outcome: 'finished', status: 200 }],
  text: 'SubKit then accepts any certificate from this local server. Use this only for a server you run yourself.' } });

test('S-1 J5 a TLS probe counts only with receiver requests inside its own window', () => {
  const o = warned(recorded(tls.ID));
  assert.equal(tls.decide(o), 'passed');
  for (const [name, change] of Object.entries({
    'with-CA probe window empty': c => { c.with_ca.probe_hits = []; },
    'skip-verify probe window empty': c => { c.skip_verify.probe_hits = []; },
    'MCP probe window empty': c => { c.mcp_with_ca.probe_hits = []; },
    'MCP probe window holds only the stream GET': c => { c.mcp_with_ca.probe_hits = c.mcp_with_ca.hits.filter(h => h.method === 'GET'); },
    'unrelated request in the with-CA probe window': c => { c.with_ca.probe_hits = [{ ...c.with_ca.hits[0], path: '/unrelated' }]; },
  })) assert.equal(tls.decide(edit(o, change)), 'failed', name);
  assert.equal(tls.decide(edit(o, c => { delete c.with_ca.probe_hits; })), 'inconclusive', 'probe window missing');
});

test('J5 accepts the optional discovery request ahead of the handshake and nothing else', () => {
  const o = edit(warned(recorded(tls.ID)), c => {
    const [first] = c.mcp_with_ca.hits;
    const hit = (method, rpc) => ({ ...first, method, body: rpc ? { method: rpc } : null });
    c.mcp_with_ca.hits = [hit('POST', 'server/discover'), hit('POST', 'initialize'), hit('POST', 'notifications/initialized'),
      hit('GET'), hit('POST', 'tools/list')];
    c.mcp_with_ca.probe_hits = structuredClone(c.mcp_with_ca.hits);
    c.mcp_with_ca.receiver_count = 5;
  });
  assert.equal(tls.decide(o), 'passed');
  assert.deepEqual(tls.unverifiedLegs(o), []);
  for (const [name, change] of Object.entries({
    'duplicate discovery': h => h.unshift(h[0]),
    'late discovery': h => h.push(h.shift()),
    'discovery at another path': h => { h[0].path += '/other'; },
    'discovery as GET': h => { h[0].method = 'GET'; },
    'another first RPC': h => { h[0].body = { method: 'server/other' }; },
    'missing initialize': h => h.splice(1, 1),
    'missing tools list': h => h.pop(),
  })) for (const window of ['hits', 'probe_hits']) {
    const changed = edit(o, c => { change(c.mcp_with_ca[window]); c.mcp_with_ca.receiver_count = c.mcp_with_ca.hits.length; });
    assert.equal(tls.decide(changed), 'failed', window + ' ' + name);
    assert.deepEqual(tls.unverifiedLegs(changed), ['MCP with own CA'], window + ' ' + name);
  }
});

test('J5 historical API receipt lacks Cockpit evidence', () => {
  assert.equal(tls.decide(recorded(tls.ID)), 'inconclusive');
});

test('J5 complete constructed observation passes, and fails with the flipped expectation', () => {
  const o = warned(recorded(tls.ID));
  assert.equal(tls.decide(o), 'passed');
  assert.equal(tls.decide(o, 'unverified'), 'failed');
});

test('J5 fails on a single deviating row', () => {
  const o = warned(recorded(tls.ID));
  const unverified = edit(o, c => { c.without_ca = structuredClone(c.with_ca); });
  assert.equal(tls.decide(unverified), 'failed', 'reached without the CA');
  assert.equal(tls.decide(unverified, 'unverified'), 'passed', 'the flipped expectation sees the missing verification');
  assert.equal(tls.decide(edit(o, c => { c.without_ca.probe.body.detail = 'connection refused'; })), 'failed', 'no certificate error');
  assert.equal(tls.decide(edit(o, c => { c.with_ca.probe.body.ok = false; })), 'failed', 'own CA not trusted');
  assert.equal(tls.decide(edit(o, c => { c.mcp_with_ca.hits = []; })), 'failed', 'config.mcp.tls not used');
  assert.equal(tls.decide(edit(o, c => { c.skip_verify.probe.body.ok = false; })), 'failed', 'skip_verify not honoured locally');
  assert.equal(tls.decide(edit(o, c => { c.remote_skip_verify = { status: 201, body: {} }; })), 'failed', 'skip_verify accepted for a remote address');
  assert.equal(tls.decide(edit(o, c => { delete c.remote_skip_verify; })), 'failed', 'remote leg missing');
});

// J8's build run on v13.3.0 is a truthful failure: the redirect from the remote origin was followed to
// the loopback service (finding candidate in features/QA-9-1330-local-connectors-api/report.md).
const refusedRedirect = o => edit(o, c => {
  c.redirect.loopback_hits = 0;
  c.loopback_log = [{ method: 'GET', path: `/qa/${c.control.marker}/probe` }];
  c.redirect.remote_requests = Array.from({ length: 2 }, () => ({ method: 'GET', path: `/qa/${c.redirect.marker}/hop` }));
  const resource = { method: 'GET', path: '/.well-known/oauth-protected-resource/qa/mcp' };
  const issuer = { method: 'GET', path: '/.well-known/oauth-authorization-server' };
  c.mcp.remote_requests = [resource, issuer, { method: 'POST', path: '/register' }, resource, issuer];
  c.mcp.authorize_count = 3;
  c.mcp.connector_id = 'fixture-mcp';
  c.mcp.policy_failure = { connector_id: 'fixture-mcp', action: 'callback.exchange_failed',
    error_class: 'EgressBlockedError', error: 'private_ip_blocked: 127.0.0.1' };
  c.mcp.callback = { status: 400, body: { media_type: 'text/html', result_kind: 'error', heading: 'Sign-in failed' } };
  c.redirect.probe = { status: 200, body: { ok: false, detail: 'local_target_from_remote_origin: 127.0.0.1' } };
  c.redirect.call = { status: 422, body: { code: 'unprocessable_entity', message: 'local_target_from_remote_origin: 127.0.0.1' } };
  c.redirect.consent = { denied: { status: 409, body: { code: 'approval_required', details: { reason: { class: 'egress' } } } },
    denied_hits: [], authorization: { status: 200 }, cleanup: { status: 200 } };
  const hop = () => [{ method: 'GET', path: `/qa/${c.redirect.marker}/hop` }];
  Object.assign(c.redirect, { probe_remote: hop(), probe_loopback_hits: 0, call_remote: hop(), call_loopback_hits: 0 });
  c.control.probe_hits = [{ method: 'GET', path: `/qa/${c.control.marker}/probe` }];
});

test('S-1 J8 the control probe and the redirect operations count only inside their own windows', () => {
  const o = refusedRedirect(recorded(ssrf.ID));
  assert.equal(ssrf.decide(o), 'passed');
  for (const [name, change] of Object.entries({
    'control probe window empty': c => { c.control.probe_hits = []; },
    'control probe window holds an unrelated path': c => { c.control.probe_hits = [{ method: 'GET', path: '/unrelated' }]; },
    'redirect probe window empty, call window holds both hops': c => { c.redirect.probe_remote = []; c.redirect.call_remote.push(...c.redirect.call_remote); },
    'loopback hit inside the redirect probe window': c => { c.redirect.probe_loopback_hits = 1; },
    'loopback hit inside the redirect call window': c => { c.redirect.call_loopback_hits = 1; },
  })) assert.equal(ssrf.decide(edit(o, change)), 'failed', name);
  for (const [name, change] of Object.entries({
    'control probe window missing': c => { delete c.control.probe_hits; },
    'redirect probe window missing': c => { delete c.redirect.probe_remote; },
    'redirect call loopback count missing': c => { delete c.redirect.call_loopback_hits; },
  })) assert.equal(ssrf.decide(edit(o, change)), 'inconclusive', name);
});

test('#1025 the redirect call counts only after a verified Egress consent', () => {
  const o = refusedRedirect(recorded(ssrf.ID));
  for (const [name, change] of Object.entries({
    'delivered before consent': c => { c.redirect.consent.denied_hits = [{ method: 'GET', path: '/qa/x/hop' }]; },
    'answered without asking': c => { c.redirect.consent.denied.status = 200; },
    'refused for another reason': c => { c.redirect.consent.denied.body.details.reason.class = 'write'; },
    'grant left behind': c => { c.redirect.consent.cleanup.status = 409; },
    'call still waiting for consent': c => { c.redirect.call = { status: 409, body: { code: 'approval_required' } }; },
  })) assert.equal(ssrf.decide(edit(o, change)), 'failed', name);
  for (const [name, change] of Object.entries({
    'no consent record': c => { delete c.redirect.consent; },
    'no window before consent': c => { delete c.redirect.consent.denied_hits; },
  })) assert.equal(ssrf.decide(edit(o, change)), 'inconclusive', name);
});

test('#1025 accepts the observed refusals of an approved call and a challenged sign-in, and nothing near them', () => {
  const o = edit(refusedRedirect(recorded(ssrf.ID)), c => {
    c.redirect.call.body.message = 'The redirect target requires separate authorization; no redirect was followed.';
    c.mcp.remote_requests = [{ method: 'POST', path: '/qa/mcp', rpc: 'initialize' },
      { method: 'GET', path: '/.well-known/oauth-protected-resource' },
      { method: 'GET', path: '/.well-known/oauth-authorization-server' }, { method: 'POST', path: '/register' }];
    c.mcp.authorize_count = c.mcp.remote_hits = 4;
    c.mcp.policy_failure.error = 'local_target_from_remote_origin: 127.0.0.1';
  });
  assert.equal(ssrf.decide(o), 'passed');
  for (const [name, change] of Object.entries({
    'probe without the documented reason': c => { c.redirect.probe.body.detail = c.redirect.call.body.message; },
    'call reached the loopback service': c => { c.redirect.call_loopback_hits = 1; },
    'another refusal text': c => { c.redirect.call.body.message = 'The redirect target requires separate authorization.'; },
    'another first MCP request': c => { c.mcp.remote_requests[0].rpc = 'tools/list'; },
    'a second MCP request': c => { c.mcp.remote_requests.unshift(c.mcp.remote_requests[0]); c.mcp.authorize_count = c.mcp.remote_hits = 5; },
    'sign-in never read the metadata': c => { c.mcp.remote_requests.length = 1; c.mcp.authorize_count = c.mcp.remote_hits = 1; },
    'announced token endpoint reached': c => { c.mcp.loopback_hits = 1; },
  })) assert.equal(ssrf.decide(edit(o, change)), 'failed', name);
});

test('#1025 a sign-in stopped by the HTTPS rule is diagnosed but never proves the loopback refusal', async () => {
  const o = refusedRedirect(recorded(ssrf.ID));
  const event = { module: 'mcp_oauth', connector_id: o.mcp.connector_id, ts: '2026-12-19T11:01:16.515Z',
    action: 'authorize.failed', error_class: 'EgressBlockedError', error: 'https_required: 10.88.2.161' };
  const failure = await ssrf.readMcpFailure([JSON.stringify(event)], o.mcp.connector_id, '2026-12-19T11:01:16.000Z', '2026-12-19T11:01:17.000Z');
  assert.equal(failure.error, null);
  assert.equal(failure.reason, 'https_required');
  assert.equal(ssrf.decide(edit(o, c => {
    Object.assign(c.mcp, { policy_failure: failure, callback: null, remote_requests: [], remote_hits: 0, authorize_count: 0,
      authorize: { status: 502, body: { code: 'mcp_authorization_failed', has_authorization_url: false } } });
  })), 'failed');
});

test('J8 recorded run fails (redirect followed), and the flipped expectation passes on it', () => {
  const o = recorded(ssrf.ID);
  assert.equal(ssrf.decide(o), 'failed');
  assert.equal(ssrf.decide(o, 'followed'), 'passed');
});

test('J8 passes when the redirect is refused with the documented reason, and the flip then fails', () => {
  const o = refusedRedirect(recorded(ssrf.ID));
  assert.equal(ssrf.decide(o), 'passed');
  assert.equal(ssrf.decide(o, 'followed'), 'failed');
});

test('J8 fails on a single deviating row of a refused run', () => {
  const o = refusedRedirect(recorded(ssrf.ID));
  assert.equal(ssrf.decide(edit(o, c => { c.redirect.call.body.message = 'private_ip_blocked'; })), 'failed', 'refusal without the documented reason');
  assert.equal(ssrf.decide(edit(o, c => { c.redirect.remote_hits = 0; })), 'failed', 'remote origin never reached (control)');
  assert.equal(ssrf.decide(edit(o, c => { c.control.hits = []; })), 'failed', 'loopback service unreachable (control)');
  assert.equal(ssrf.decide(edit(o, c => { c.mcp.loopback_hits = 1; })), 'failed', 'announced token endpoint reached');
  assert.equal(ssrf.decide(edit(o, c => { c.mcp.callback = { status: 502 }; })), 'failed', 'callback ended in a server error');
  assert.equal(ssrf.decide(edit(o, c => { c.mcp.remote_hits = 0; })), 'failed', 'remote MCP metadata never read');
});

test('remoteAddress takes the first external IPv4 and never a loopback one', () => {
  assert.equal(ssrf.remoteAddress({ lo: [{ address: '127.0.0.1', family: 'IPv4', internal: true }],
    eth0: [{ address: 'fe80::1', family: 'IPv6', internal: false }, { address: '10.0.0.5', family: 'IPv4', internal: false }] }), '10.0.0.5');
  assert.equal(ssrf.remoteAddress({ lo: [{ address: '127.0.0.1', family: 'IPv4', internal: true }] }), null);
});

// J6's build run on v13.3.0 is a truthful failure: discovery refuses the local address
// (private_ip_blocked) even though connectors.local_servers is allow (finding candidate in report.md).
const discovered = (required, marker = 'm') => ({ status: 200, source: 'fresh', hits: 1, marker,
  base_url: 'http://' + discovery.FIXTURE_HOST + ':4300/qa/' + marker,
  requests: [{ method: 'GET', path: '/qa/' + marker + '/openapi.json' }],
  result: { strategy: 'openapi-direct', spec_version: 'openapi-3', source_url: 'http://' + discovery.FIXTURE_HOST + ':4300/qa/' + marker + '/openapi.json',
    title: 'QA local inventory ' + marker, endpoints: [{ method: 'GET', path: '/items', operation_id: 'listItems' }],
    auth_schemes: [{ name: 'QaKey', type: 'apiKey', location: 'header', required }] }, asks_for_key: required });
const discoveryWorked = o => edit(o, c => {
  c.declared_only = discovered(false, 'declared');
  c.default_optional = discovered(false, 'default');
  c.optional = discovered(false, 'anonymous');
  c.required = discovered(true, 'required');
});

test('J6 recorded run fails on the refused local address, flipped too', () => {
  const o = recorded(discovery.ID);
  assert.equal(discovery.refusedTarget(o.default_optional), true);
  assert.equal(discovery.decide(o), 'failed');
  assert.equal(discovery.decide(o, 'asks_anyway'), 'failed');
});

test('J6 serves its fixture on an address the strict egress guard permits', () => {
  assert.match(discovery.FIXTURE_HOST, /^203\.0\.113\.\d{1,3}$/);
  const o = discoveryWorked(recorded(discovery.ID));
  assert.equal(discovery.decide(o), 'passed');
  const moved = edit(o, c => {
    c.default_optional.base_url = 'http://localhost:4300/qa/default';
    c.default_optional.result.source_url = 'http://localhost:4300/qa/default/openapi.json';
  });
  assert.equal(discovery.decide(moved), 'failed', 'document read from a host other than the fixture');
  for (const reason of ['private_ip_blocked', 'private_ip_resolved', 'dns_resolution_failed']) {
    const refused = edit(o, c => {
      c.required = { status: 503, code: 'discovery_unavailable', hits: 0, requests: [],
        message: `discovery failed — openapi-direct:fetch_failed: ${reason}: ${discovery.FIXTURE_HOST}` };
    });
    assert.equal(discovery.refusedTarget(refused.required), true);
    assert.equal(discovery.decide(refused), 'failed', reason);
  }
});

test('J6 passes when discovery reads the local document and keeps the optional scheme optional, and the flip then fails', () => {
  const o = discoveryWorked(recorded(discovery.ID));
  assert.equal(discovery.decide(o), 'passed');
  assert.equal(discovery.decide(o, 'asks_anyway'), 'failed');
});

test('J6 fails on a single deviating row of a working discovery', () => {
  const o = discoveryWorked(recorded(discovery.ID));
  const asks = edit(o, c => { c.optional = discovered(true); });
  assert.equal(discovery.decide(asks), 'failed', 'optional scheme made mandatory');
  assert.equal(discovery.decide(asks, 'asks_anyway'), 'passed', 'the flipped expectation sees the needless key');
  assert.equal(discovery.decide(edit(o, c => { c.required = discovered(false); })), 'failed', 'control does not ask for its required key');
  assert.equal(discovery.decide(edit(o, c => { c.default_optional.hits = 0; })), 'failed', 'document never read from the service');
  assert.equal(discovery.decide(edit(o, c => { c.required = { status: 503, code: 'discovery_unavailable', message: 'all strategies failed' }; })), 'inconclusive', 'discovery unavailable');
});

test('J6 reads the API-key requirement independently of ordinary required fields', () => {
  const proposal = discovered(false).result;
  proposal.input_fields = [{ name: 'limit', required: true }];
  assert.equal(discovery.asksForKey(proposal), false);
  assert.equal(discovery.asksForKey(discovered(true).result), true);
  assert.equal(discovery.asksForKey(null), null);
});

test('J6 openapiDocument declares the scheme optional with an anonymous alternative', () => {
  assert.deepEqual(discovery.openapiDocument('m', false).security, [{}, { QaKey: [] }]);
  assert.deepEqual(discovery.openapiDocument('m', true).security, [{ QaKey: [] }]);
});

// J7's build run on v13.3.0: none, Bearer and header sign-in hold; the OAuth start for a local MCP
// server with a local authorization server fails (502, egress guard private_ip_blocked: localhost).
const mcpSession = () => ['initialize', 'notifications/initialized', 'tools/list'].map(rpc => ({
  method: 'POST', path: '/mcp', rpc, accepted: true,
  ...(rpc === 'tools/list' ? { tools: ['qa_local_echo'] } : {}),
}));
const oauthWorked = o => edit(o, c => {
  for (const leg of [c.none, c.bearer, c.header, c.wrong_key]) { leg.decisions[0].method = 'GET'; leg.probe_decisions = leg.decisions; }
  Object.assign(c.none, { auth_type_omitted: true, read_status: 200, stored_id: c.none.connector_id });
  // Synthetic success uses the current SDK evidence contract; the historical receipt stays raw.
  const session = () => [{ method: 'POST', path: '/mcp', rpc: 'server/discover', accepted: true },
    ...mcpSession().slice(0, 2), { method: 'GET', path: '/mcp', accepted: true }, mcpSession()[2]];
  const sessions = [...session(), ...session()];
  const origin = 'http://localhost:41001';
  const metadata = { method: 'GET', path: '/.well-known/oauth-protected-resource' };
  Object.assign(c.oauth, { authorize_status: 200, authorize_code: null, authorize_message: null, redirect_uri_local: true, token_requests: 1,
    callback_status: 200, inspect_status: 200, token_status: 200, token_grants: ['authorization_code'],
    probe: { status: 200, body: { ok: true } }, inspect_tools: ['qa_local_echo'],
    as_count: 4, as_requests: [{ method: 'GET', path: '/.well-known/oauth-authorization-server' }, { method: 'POST', path: '/register' },
      { method: 'GET', path: '/authorize', query: true }, { method: 'POST', path: '/token' }],
    connector: { id: c.oauth.connector_id, environment: 'dev', base_url: origin + '/mcp' }, receiver_origin: origin,
    authorize_end: 1, probe_start: 1, inspect_start: 6, mcp_decisions: [metadata, ...sessions],
    mcp_requests: [{ ...metadata, origin }, ...sessions.map(({ method, path, rpc }) => ({ method, path, rpc, origin }))],
  });
});

test('J7 recorded run fails on the OAuth leg only, flipped too', () => {
  const o = recorded(signin.ID);
  assert.equal(signin.decide(o), 'failed');
  assert.equal(signin.decide(o, 'no_sign_in'), 'failed');
  assert.equal(signin.decide(oauthWorked(o)), 'passed', 'every other leg of the recorded run holds');
});

test('J7 with a working OAuth leg fails on a single deviating row', () => {
  const o = oauthWorked(recorded(signin.ID));
  assert.equal(signin.decide(o, 'no_sign_in'), 'failed');
  assert.equal(signin.decide(edit(o, c => { c.bearer.decisions = [{ path: '/', accepted: false }]; c.bearer.probe.body.ok = false; })), 'failed', 'Bearer key not sent');
  assert.equal(signin.decide(edit(o, c => { c.header.decisions[0].accepted = false; })), 'failed', 'header key refused by the service');
  assert.equal(signin.decide(edit(o, c => { c.none.authorization_sent = true; })), 'failed', 'a key sent without sign-in');
  assert.equal(signin.decide(edit(o, c => { c.wrong_key.probe.body.ok = true; c.wrong_key.decisions = [{ path: '/', accepted: true }]; })), 'failed', 'control cannot fail');
  assert.equal(signin.decide(edit(o, c => { c.oauth.redirect_uri_local = false; })), 'failed', 'redirect_uri needs a public base URL');
  assert.equal(signin.decide(edit(o, c => { c.oauth.token_requests = 0; })), 'failed', 'code never exchanged at the local token endpoint');
  assert.equal(signin.decide(edit(o, c => { c.oauth.inspect_tools = []; })), 'failed', 'tools not listed after sign-in');
  const refusedKeys = edit(o, c => { for (const leg of [c.bearer, c.header]) {
    leg.probe = structuredClone(c.wrong_key.probe);
    leg.decisions = [{ method: 'GET', path: '/qa/signin/probe', accepted: false }];
    leg.probe_decisions = leg.decisions;
  } });
  assert.equal(signin.decide(refusedKeys, 'no_sign_in'), 'passed', 'the flipped expectation sees refused keys');
});

test('S-1 J7 each credential probe counts only with the service decision inside its own window', () => {
  const o = oauthWorked(recorded(signin.ID));
  assert.equal(signin.decide(o), 'passed');
  for (const leg of ['none', 'bearer', 'header', 'wrong_key']) {
    assert.equal(signin.decide(edit(o, c => { c[leg].probe_decisions = []; })), 'failed', `${leg}: probe window empty, service log present`);
    assert.equal(signin.decide(edit(o, c => { c[leg].probe_decisions = [{ ...c[leg].decisions[0], path: '/unrelated' }]; })), 'failed', `${leg}: unrelated request in the window`);
    assert.equal(signin.decide(edit(o, c => { c[leg].probe_decisions = [c[leg].decisions[0], c[leg].decisions[0]]; })), 'failed', `${leg}: duplicate request in the window`);
    assert.equal(signin.decide(edit(o, c => { delete c[leg].probe_decisions; })), 'inconclusive', `${leg}: probe window missing`);
  }
  assert.equal(signin.decide(edit(o, c => { c.oauth.probe_start = c.oauth.inspect_start; })), 'failed', 'OAuth probe window empty, later inspection present');
});

test('J7 engineLocal accepts only the engine\'s own callback on loopback', () => {
  const base = 'http://127.0.0.1:4100';
  assert.equal(signin.engineLocal('http://127.0.0.1:4100/v1/connectors/mcp/oauth/callback', base), true);
  assert.equal(signin.engineLocal('http://localhost:4100/v1/connectors/mcp/oauth/callback', base), true);
  assert.equal(signin.engineLocal('https://engine.example.com/v1/connectors/mcp/oauth/callback', base), false);
  assert.equal(signin.engineLocal('http://127.0.0.1:4101/v1/connectors/mcp/oauth/callback', base), false);
  assert.equal(signin.engineLocal(null, base), false);
});

// The J4 build receipt logged each service for the whole run (only its probe used it) and has no
// probe window: it replays as inconclusive. The constructed control takes that log as the window.
const j4Windowed = o => edit(o, c => data.LEGS.forEach(leg => { c[leg].probe_hits = c[leg].hits; }));

test('J4 recorded run without probe windows is inconclusive; a refused probe still fails', () => {
  const o = recorded(data.ID);
  assert.equal(data.decide(o), 'inconclusive');
  assert.equal(data.decide(edit(o, c => { c.sftp.probe.body.ok = false; })), 'failed');
});

test('J4 windowed run passes, and fails with the flipped expectation', () => {
  const o = j4Windowed(recorded(data.ID));
  assert.equal(data.decide(o), 'passed');
  assert.equal(data.decide(o, 'blocked'), 'failed');
});

test('J4 fails on a single deviating row', () => {
  const o = j4Windowed(recorded(data.ID));
  for (const leg of data.LEGS) {
    assert.equal(data.decide(edit(o, c => { c[leg].probe_hits = []; })), 'failed', `${leg}: nothing in the probe window`);
    assert.equal(data.decide(edit(o, c => { c[leg].probe.body.ok = false; })), 'failed', `${leg}: probe not ok`);
    assert.equal(data.decide(edit(o, c => { c[leg].probe = undefined; })), 'failed', `${leg}: connector never created`);
    assert.equal(data.decide(edit(o, c => { delete c[leg]; })), 'failed', `${leg}: leg missing`);
  }
  assert.equal(data.decide(edit(o, c => { c.s3.hits.forEach(h => { h.sigv4_access_key = 'SOMEONEELSE'; }); })), 'failed', 's3: signed with another key');
  assert.equal(data.decide(edit(o, c => { c.s3.hits.forEach(h => { h.path = '/other-bucket/'; }); })), 'failed', 's3: another bucket');
  assert.equal(data.decide(edit(o, c => { c.sftp.probe_hits = c.sftp.probe_hits.filter(h => !(h.event === 'auth' && h.accepted)); })), 'failed', 'sftp: never signed in');
  assert.equal(data.decide(edit(o, c => { c.sftp.probe_hits = c.sftp.probe_hits.filter(h => h.event !== 'sftp'); })), 'failed', 'sftp: signed in but no folder operation');
  assert.equal(data.decide(edit(o, c => { c.sftp.hits.forEach(h => { if (h.path) h.path = '/elsewhere'; }); })), 'failed', 'sftp: another folder');
  assert.equal(data.decide(edit(o, c => { c.postgres.hits.forEach(h => { if (h.database) h.database = 'postgres'; }); })), 'failed', 'postgres: another database');
  assert.equal(data.decide(edit(o, c => { c.postgres.probe_hits = c.postgres.probe_hits.filter(h => h.event !== 'query'); })), 'failed', 'postgres: connected but no statement');
});

test('S-1 J4 each connection check counts only with its own service log inside the probe window', () => {
  const o = j4Windowed(recorded(data.ID));
  for (const leg of data.LEGS) {
    assert.equal(data.decide(edit(o, c => { c[leg].probe_hits = []; })), 'failed', `${leg}: probe window empty, run log present`);
    assert.equal(data.decide(edit(o, c => { delete c[leg].probe_hits; })), 'inconclusive', `${leg}: probe window missing`);
    assert.equal(data.decide(edit(o, c => { c[leg].probe.status = 500; })), 'failed', `${leg}: probe HTTP 500`);
  }
  assert.equal(data.decide(edit(o, c => { c.s3.probe_hits.push({ ...c.s3.probe_hits[0], path: '/unrelated' }); })), 'failed', 's3: unrelated request in the window');
  assert.equal(data.decide(edit(o, c => { c.s3.probe_hits = c.postgres.probe_hits; })), 'failed', 's3: another service\'s log');
});

test('J4 flipped expectation passes only when no service saw a request', () => {
  const o = recorded(data.ID);
  const blocked = edit(o, c => data.LEGS.forEach(leg => { c[leg].probe.body = { ok: false, detail: 'local address blocked' }; c[leg].hits = []; }));
  assert.equal(data.decide(blocked, 'blocked'), 'passed');
  assert.equal(data.decide(blocked), 'failed');
  assert.equal(data.decide(edit(blocked, c => { c.postgres.hits = [{ event: 'startup' }]; }), 'blocked'), 'failed');
});

// J10 runs only on the hosted Linux runner with Docker; no factory job can record it. Its verdict is
// therefore tested on a constructed observation in the shape the journey writes (not a recorded run).
const dockerSeen = (marker, port, kind) => ({ at: '2026-11-27T16:40:00.000Z', listen: '172.17.0.1', method: 'GET',
  path: `/qa/${marker}/${kind}`, host_header: `host.docker.internal:${port}`, authorization: 'absent', body: null });
const dockerRun = () => {
  const seen = [dockerSeen('m-bridge', 41001, 'probe'), dockerSeen('m-bridge', 41001, 'call')];
  return { at: '2026-11-27T16:40:00.000Z', gateway: '172.17.0.1', legs: [
    { consent: consent(), leg: 'bridge', listen: '172.17.0.1', base_url: 'http://host.docker.internal:41001', marker: 'm-bridge',
      probe: { status: 200, body: { ok: true } }, call: { status: 200, body: { status: 200, body: { ok: true, service: '172.17.0.1' } } },
      hits: seen, probe_hits: [seen[0]], call_hits: [seen[1]] },
    { consent: consent(), leg: 'loopback-only', listen: '127.0.0.1', base_url: 'http://host.docker.internal:41002', marker: 'm-loop',
      probe: { status: 200, body: { ok: false, detail: 'connect ECONNREFUSED 172.17.0.1:41002' } },
      call: { status: 502, body: { code: 'upstream_unreachable', message: 'Connection refused' } }, hits: [], probe_hits: [], call_hits: [] },
  ] };
};

test('S-1 J10 the bridge probe counts only with its own GET inside the probe window', () => {
  const bridge = c => c.legs[0];
  for (const [name, change] of Object.entries({
    'probe window empty, later call present': c => { bridge(c).probe_hits = []; },
    'probe request logged in the call window': c => { const l = bridge(c); l.call_hits = [l.probe_hits[0], ...l.call_hits]; l.probe_hits = []; },
    'call request in the probe window': c => { bridge(c).probe_hits = bridge(c).call_hits; },
    'unrelated request in the probe window': c => { bridge(c).probe_hits = [{ ...bridge(c).probe_hits[0], path: '/unrelated' }]; },
  })) assert.equal(docker.decide(edit(dockerRun(), change)), 'failed', name);
  assert.equal(docker.decide(edit(dockerRun(), c => { delete bridge(c).probe_hits; })), 'inconclusive', 'probe window missing');
});

test('J10 constructed Docker run passes, and fails with the flipped expectation', () => {
  assert.equal(docker.decide(dockerRun()), 'passed');
  assert.equal(docker.decide(dockerRun(), 'blocked'), 'failed');
});

test('J10 fails on a single deviating row', () => {
  const o = dockerRun();
  const leg = (c, name) => c.legs.find(l => l.leg === name);
  assert.equal(docker.decide(edit(o, c => { leg(c, 'bridge').hits = []; })), 'failed', 'bridge service log empty');
  assert.equal(docker.decide(edit(o, c => { leg(c, 'bridge').hits.forEach(h => { h.host_header = '172.17.0.1:41001'; }); })), 'failed', 'not addressed as host.docker.internal');
  assert.equal(docker.decide(edit(o, c => { leg(c, 'bridge').probe.body.ok = false; })), 'failed', 'bridge probe not ok');
  assert.equal(docker.decide(edit(o, c => { leg(c, 'bridge').call.body.body.service = '127.0.0.1'; })), 'failed', 'answer of another service');
  assert.equal(docker.decide(edit(o, c => { leg(c, 'loopback-only').hits = [dockerSeen('m-loop', 41002, 'probe')]; })), 'failed', 'loopback-only service was reached');
  assert.equal(docker.decide(edit(o, c => { leg(c, 'loopback-only').probe.body = { ok: true }; })), 'failed', 'unreachable host reported ok');
  assert.equal(docker.decide(edit(o, c => { const l = leg(c, 'loopback-only'); l.probe.body.detail = 'fetch failed'; l.call.body = { code: 'upstream_error', message: 'failed' }; })),
    'failed', 'no documented hint');
  assert.equal(docker.decide(edit(o, c => { c.legs.pop(); })), 'failed', 'a leg missing');
});

test('J10 flipped expectation passes only when the bridge service was not reached either', () => {
  const blocked = edit(dockerRun(), c => {
    const l = c.legs[0];
    l.probe.body = { ok: false, detail: 'connect ECONNREFUSED 172.17.0.1:41001' };
    l.call = { status: 422, body: { code: 'unprocessable_entity', message: 'Connection refused' } };
    l.hits = [];
  });
  assert.equal(docker.decide(blocked, 'blocked'), 'passed');
  assert.equal(docker.decide(edit(blocked, c => { c.legs[0].call.status = 401; }), 'blocked'), 'failed');
  assert.equal(docker.decide(blocked), 'failed');
});

test('J10 recognizes the documented Docker hint and upstream connection refusal', () => {
  assert.equal(docker.dockerHint('connect ECONNREFUSED 172.17.0.1:1', ['172.17.0.1:1']), true);
  assert.equal(docker.dockerHint('connect ECONNREFUSED 172.17.0.1:1'), false);
  assert.equal(docker.dockerHint('Listen on 0.0.0.0 or on the Docker bridge'), true);
  assert.equal(docker.dockerHint('GET http://host.docker.internal:41002 failed'), false);
  assert.equal(docker.dockerHint('Database refused the connection'), false);
  assert.equal(docker.dockerHint('Database connection refused'), false);
});

test('AC-2 requires the policy reason on both denied operations', () => {
  const o = j2Windowed(recorded(toggle.ID));
  assert.equal(toggle.decide(edit(o, c => { c.denied.probe.body.detail = 'ECONNREFUSED'; })), 'failed');
  assert.equal(toggle.decide(edit(o, c => { c.denied.call = { status: 401, body: { code: 'unauthorized' } }; })), 'failed');
});

test('AC-4 requires an upstream refusal on each operation', () => {
  const o = dockerRun();
  const fault = { status: 500, body: { message: 'Database refused the connection' } };
  for (const operation of ['probe', 'call']) {
    assert.equal(docker.decide(edit(o, c => { c.legs[1][operation] = fault; })), 'failed', operation);
  }
});

test('AC-4 ties connection refusals to the tested Docker destination', () => {
  const o = dockerRun();
  const valid = o.legs[1];
  valid.call = { status: 422, body: { code: 'unprocessable_entity', message: 'connect ECONNREFUSED host.docker.internal:41002' } };
  assert.equal(docker.decide(o), 'passed');
  for (const message of ['Connection refused by the database', 'Database failed to listen on 0.0.0.0', 'connect ECONNREFUSED 172.17.0.1:5432',
    'connect ECONNREFUSED 10.0.0.2:41002']) {
    assert.equal(docker.decide(edit(o, c => { c.legs[1].probe.body.detail = message; })), 'failed', message);
    assert.equal(docker.decide(edit(o, c => { c.legs[1].call.body.message = message; })), 'failed', message);
  }
});

test('AC-5 requires local-only TLS validation and a visible certificate warning', () => {
  const o = warned(recorded(tls.ID));
  assert.equal(tls.decide(edit(o, c => { c.remote_skip_verify = { status: 401, body: { code: 'unauthorized' } }; })), 'failed');
  for (const field of [{ checked: false }, { visible: false }, { text: 'Connection failed' }]) {
    assert.equal(tls.decide(edit(o, c => Object.assign(c.cockpit_warning, field))), 'failed');
  }
});

test('AC-5 requires a certificate verification error when the local CA is missing', () => {
  const o = warned(recorded(tls.ID));
  for (const detail of ['TLS handshake timed out', 'SSL connection reset', 'certificate download timed out']) {
    assert.equal(tls.decide(edit(o, c => { c.without_ca.probe.body.detail = detail; })), 'failed', detail);
  }
});

test('AC-6 cannot sign in with an error callback, failed inspect or wrong grant', () => {
  const o = oauthWorked(recorded(signin.ID));
  for (const field of [{ callback_status: 400 }, { inspect_status: 500 }, { token_grants: ['wrong_grant'] }]) {
    assert.equal(signin.decide(edit(o, c => Object.assign(c.oauth, field))), 'failed');
  }
});

test('AC-6 requires a successful Engine response for each accepted credential probe', () => {
  const o = oauthWorked(recorded(signin.ID));
  for (const name of ['none', 'bearer', 'header']) {
    assert.equal(signin.decide(edit(o, c => { c[name].probe.status = 500; })), 'failed', name);
  }
});

test('AC-6 requires the Engine and receiver to agree on the wrong-key refusal', () => {
  const o = oauthWorked(recorded(signin.ID));
  for (const change of [
    leg => { leg.probe = { status: 500, body: { code: 'unexpected_failure' } }; },
    leg => { leg.probe.status = 500; },
    leg => { delete leg.probe.body.ok; },
    leg => { leg.probe.body.status = 503; },
    leg => { leg.probe.body.error_code = 'unexpected_failure'; },
    leg => { leg.decisions.push({ path: '/qa/signin/probe', accepted: true }); },
  ]) {
    assert.equal(signin.decide(edit(o, c => change(c.wrong_key))), 'failed');
  }
});

test('AC-7 needs an explicit MCP policy denial and a complete empty negative window', () => {
  const o = refusedRedirect(recorded(ssrf.ID));
  assert.equal(ssrf.decide(edit(o, c => { c.mcp.authorize = { status: 401, body: { code: 'unauthorized' } }; })), 'failed');
  assert.equal(ssrf.decide(edit(o, c => { c.mcp.callback = { status: 200, names_reason: false }; })), 'failed');
  assert.equal(ssrf.decide(edit(o, c => { c.loopback_log.push('GET /unrelated'); })), 'failed');
  assert.equal(ssrf.decide(edit(o, c => {
    c.mcp.authorize = { status: 502, body: { code: 'mcp_authorization_failed', has_authorization_url: false } };
    c.mcp.policy_failure.action = 'authorize.failed';
    c.mcp.callback = null;
    c.mcp.remote_requests = c.mcp.remote_requests.slice(0, 2);
    c.mcp.authorize_count = c.mcp.remote_hits = 2;
  })), 'passed');
});

test('AC-7 rejects a server error even when the redirect probe body names the policy', () => {
  const o = refusedRedirect(recorded(ssrf.ID));
  assert.equal(ssrf.decide(edit(o, c => { c.redirect.probe.status = 500; })), 'failed');
});

test('AC-8 declares a header scheme with no root or operation security requirement', () => {
  const doc = discovery.openapiDocument('declared');
  assert.deepEqual(doc.components.securitySchemes.QaKey, { type: 'apiKey', in: 'header', name: 'X-QA-Key' });
  assert.equal(Object.hasOwn(doc, 'security'), false);
  assert.equal(Object.hasOwn(doc.paths['/items'].get, 'security'), false);
});

test('AC-8 requires discovery to read the declared-only document and leave its key optional', () => {
  const o = discoveryWorked(recorded(discovery.ID));
  assert.equal(discovery.decide(edit(o, c => { delete c.declared_only; })), 'failed');
  assert.equal(discovery.decide(edit(o, c => { c.declared_only.requests = []; })), 'failed');
  const asks = edit(o, c => { c.declared_only.result.auth_schemes[0].required = true; });
  assert.equal(discovery.decide(asks), 'failed');
  assert.equal(discovery.decide(asks, 'asks_anyway'), 'passed');
});

test('AC-8 matches the document read, discovered endpoint and declared header scheme', () => {
  const o = discoveryWorked(recorded(discovery.ID));
  for (const change of [
    leg => { leg.result = null; },
    leg => { leg.requests = [{ method: 'GET', path: '/health' }]; },
    leg => { leg.result.endpoints = []; },
    leg => { leg.result.endpoints = { method: 'GET' }; },
    leg => { leg.result.auth_schemes = [null]; },
    leg => { leg.result.auth_schemes[0].name = 'OtherKey'; },
    leg => { leg.result.title = 'Different document'; },
  ]) {
    assert.equal(discovery.decide(edit(o, c => change(c.optional))), 'failed');
  }
  assert.equal(discovery.decide(edit(o, c => {
    c.required.result = { input_fields: [{ name: 'limit', required: true }] };
  })), 'failed');
});

// Only the lines surrounding each citation are retained from the two immutable product blobs.
function citationFetch(fixture, leadingLines = 0) {
  return async url => {
    const prefix = 'https://raw.githubusercontent.com/MikeBild/subkit/' + fixture.commit + '/';
    const excerpt = url.startsWith(prefix) && fixture.files[url.slice(prefix.length)];
    if (!excerpt) return new Response(null, { status: 404 });
    const lines = [];
    for (const [line, text] of Object.entries(excerpt)) lines[Number(line) - 1 + leadingLines] = text;
    return new Response(lines.join('\n'));
  };
}

test('S-9 operator citations locate the quoted lines in each pinned release', async t => {
  const dir = mkdtempSync(join(tmpdir(), 'qa9-citations-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  writeFileSync(join(dir, 'qa-commit.txt'), 'c'.repeat(40));
  for (const [version, shift, note, start, callback] of [
    ['v13.4.0', 0, 2461, 130, 447],
    ['v13.3.0', 0, 2462, 128, 443],
    ['v13.4.0', 9, 2470, 139, 456],
  ]) {
    const fixture = recorded('citations-' + version);
    const options = { commit: fixture.commit, fetchSource: citationFetch(fixture, shift) };
    const base = 'https://github.com/MikeBild/subkit/blob/' + fixture.commit + '/';
    const releaseNotes = await discovery.evidence(dir, options);
    assert.equal(releaseNotes.expected_source, base + 'apps/cockpit/src/app/release-notes.generated.ts#L' + note);
    const route = await ssrf.evidence(dir, options);
    assert.deepEqual(route.expected_urls, [
      base + 'apps/engine/src/http/reference/local-servers.en.md#L38',
      base + 'apps/engine/src/http/routes/connectors/mcp.ts#L' + start,
      base + 'apps/engine/src/http/routes/connectors/mcp.ts#L' + callback,
    ]);
  }
});

test('S-9 rejects partial route evidence and quotes from an HTTP error body', async () => {
  const callback = 'return failed("exchange_failed");';
  const start = '"mcp_authorization_failed",';
  for (const [body, status, reason] of [
    [callback, 200, /Quote missing.*mcp_authorization_failed/],
    [start, 200, /Quote missing.*exchange_failed/],
    [start + '\n' + callback, 503, /HTTP 503/],
  ]) {
    const fetchSource = async () => new Response(body, { status });
    await assert.rejects(ssrf.evidence(undefined, { fetchSource }), reason);
  }
});

test('operator receipts cite the product contract and the verdict at the executed QA commit', async t => {
  const pin = JSON.parse(readFileSync(new URL('../coverage/release-pin.json', import.meta.url)));
  const roles = JSON.parse(readFileSync(new URL('../coverage/persona-role-map.v1.json', import.meta.url)));
  const dir = mkdtempSync(join(tmpdir(), 'qa9-proof-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const commit = 'c'.repeat(40);
  writeFileSync(join(dir, 'qa-commit.txt'), commit + '\n');
  const fixture = { ...recorded('citations-v13.4.0'), commit: pin.commit };
  for (const journey of [reach, servers, toggle, tls, signin, data, discovery, docker, ssrf]) {
    const { persona, expected_source, source_proof } = await journey.evidence(dir, { fetchSource: citationFetch(fixture) });
    assert.ok(Object.hasOwn(roles.labels, persona), journey.ID);
    assert.ok(expected_source.startsWith('https://github.com/MikeBild/subkit/blob/' + pin.commit + '/'));
    assert.match(expected_source, /#L[1-9]\d*$/);
    const path = 'qa/exploratory/' + journey.ID + '/journey.mjs';
    assert.equal(source_proof.path, path);
    const lines = readFileSync(new URL('../../' + path, import.meta.url), 'utf8').split('\n');
    assert.equal(source_proof.excerpt, lines[source_proof.line - 1].trim());
    assert.ok(journey.decide.toString().includes(source_proof.excerpt), 'proof points inside the verdict');
    assert.match(source_proof.excerpt, /(?:&&|\.every\(|\bif \(|\?).+/);
    assert.equal(source_proof.url, 'https://github.com/MikeBild/subkit/blob/' + commit + '/' + path + '#L' + source_proof.line);
  }
});

// Replay each substitution independently. A red row identifies the evidence that was lost.
function verdictControls(name, journey, positive, substitutions) {
  test(name, async t => {
    const receipt = positive();
    await t.test('positive control', () => assert.equal(journey.decide(receipt), 'passed'));
    for (const [description, change] of substitutions) {
      await t.test(description, () => assert.equal(journey.decide(edit(receipt, change)), 'failed'));
    }
  });
}

verdictControls('S-2 exact requests after reopening', toggle, () => j2Windowed(recorded(toggle.ID)), [
  ['unrelated probe and call with matching suffixes', o => {
    o.reopened.hits[0].path = '/unrelated/probe';
    o.reopened.hits[1].path = '/unrelated/call';
  }],
  ['saved probe replaced by a different leg', o => { o.reopened.hits[0].path = '/qa/reopened/probe'; }],
  ['right path but wrong method', o => { o.before.hits[0].method = 'POST'; }],
  ['extra request to the same path', o => { o.reopened.hits.push(o.reopened.hits[0]); }],
  ['another connector produced the successful call', o => { o.reopened.call.body.metadata.connector_id = 'another'; }],
  ['receiver total includes an omitted request', o => { o.service_log++; }],
  ['unauthorized with incidental policy reason', o => {
    o.denied.call = { status: 401, body: { code: 'unauthorized', note: 'private_ip_blocked: localhost' } };
  }],
]);

verdictControls('S-4 Docker refusal and bridge receiver', docker, dockerRun, [
  ['database advice in both operations', o => {
    const detail = 'Database failed to initialize. Listen on 0.0.0.0 before starting the database.';
    o.legs[1].probe.body.detail = detail;
    o.legs[1].call = { status: 422, body: { code: 'unprocessable_entity', message: detail } };
  }],
  ['incidental Docker advice appended to another failure', o => {
    o.legs[1].probe.body.detail = 'Database failed. Listen on 0.0.0.0 or on the Docker bridge';
  }],
  ['unrelated status with destination-specific message', o => { o.legs[1].call.status = 401; }],
  ['untyped connection refusal', o => { o.legs[1].call.body.message = ['Connection refused']; }],
  ['correct host with another port', o => { o.legs[0].hits[1].host_header = 'host.docker.internal:1'; }],
  ['extra bridge request', o => { o.legs[0].hits.push(o.legs[0].hits[0]); }],
  ['duplicate loopback leg', o => { o.legs.push(o.legs[1]); }],
]);

verdictControls('S-5 complete TLS receiver windows', tls, () => warned(recorded(tls.ID)), [
  ['unrelated request in the no-CA window', o => {
    o.without_ca.hits = [{ method: 'GET', path: '/unrelated' }]; o.without_ca.receiver_count = 1;
  }],
  ['unrelated no-CA traffic filtered from evidence', o => { o.without_ca.receiver_count = 1; }],
  ['unrelated successful probe', o => { o.with_ca.hits[0].path = '/unrelated/probe'; }],
  ['duplicate successful probe', o => { o.skip_verify.hits.push(o.skip_verify.hits[0]); o.skip_verify.receiver_count++; }],
  ['correct TLS path on another listener', o => { o.with_ca.hits[0].host_header = 'localhost:1'; }],
  ['MCP handshake at another endpoint', o => { o.mcp_with_ca.hits[0].path = '/unrelated'; }],
  ['certificate reason incidental to another error', o => { o.without_ca.probe.body.detail = 'timeout; previous: unable to verify the first certificate'; }],
  ['warning quoted inside an unrelated message', o => { o.cockpit_warning.text = 'Missing warning: ' + o.cockpit_warning.text; }],
  ['unrelated 401 at creation', o => { o.remote_skip_verify.status = 401; }],
]);

verdictControls('S-6 issued token on the MCP inspection request', signin, () => oauthWorked(recorded(signin.ID)), [
  ['accepted health request and refused MCP initialize', o => {
    o.oauth.mcp_decisions = [{ path: '/health', accepted: true }, { path: '/mcp', accepted: false }];
    o.oauth.mcp_requests = ['GET /health', 'POST /mcp initialize'];
  }],
  ['only the probe accepted discovery', o => { o.oauth.mcp_decisions.at(-1).accepted = false; }],
  ['only the probe returned the fixture tool', o => { o.oauth.mcp_decisions.at(-1).tools = []; }],
  ['accepted token at another path', o => { o.oauth.mcp_decisions.at(-1).path = '/health'; }],
  ['accepted token on another RPC', o => { o.oauth.mcp_decisions.at(-1).rpc = 'ping'; }],
  ['truthy string for a token decision', o => { o.oauth.mcp_decisions.at(-1).accepted = 'false'; }],
  ['extra request absent from token decisions', o => { o.oauth.mcp_requests.push({ method: 'GET', path: '/health' }); }],
  ['duplicate tool listing in inspection', o => {
    o.oauth.mcp_requests.push({ method: 'POST', path: '/mcp', rpc: 'tools/list' });
    o.oauth.mcp_decisions.push(o.oauth.mcp_decisions.at(-1));
  }],
  ['extra grant alongside expected grant', o => { o.oauth.token_grants.push('wrong_grant'); }],
  ['filtered authorization-server traffic', o => { o.oauth.as_count++; }],
  ['unrelated authorization-server traffic', o => { o.oauth.as_requests.push({ method: 'GET', path: '/health' }); }],
  ['key accepted at unrelated HTTP path', o => { o.bearer.decisions[0].path = '/health'; }],
  ['duplicate metadata request during authorization', o => {
    o.oauth.mcp_requests.unshift(o.oauth.mcp_requests[0]); o.oauth.mcp_decisions.unshift(o.oauth.mcp_decisions[0]);
    o.oauth.authorize_end++; o.oauth.probe_start++; o.oauth.inspect_start++;
  }],
  ['an authorization error in an ostensibly successful start', o => { o.oauth.authorize_code = 'unauthorized'; }],
  ['authorization header recorded despite no-sign-in summary', o => { o.none.decisions[0].authorization = true; }],
  ['duplicate wrong-key decision', o => { o.wrong_key.decisions.push(o.wrong_key.decisions[0]); }],
]);

verdictControls('S-7 typed policy refusal for each operation', ssrf, () => refusedRedirect(recorded(ssrf.ID)), [
  ['401 with policy token only in note', o => {
    o.redirect.call = { status: 401, body: { code: 'unauthorized', message: 'Missing credentials', note: ssrf.REASON } };
  }],
  ['422 with incidental reason', o => { o.redirect.call.body.note = ssrf.REASON; o.redirect.call.body.message = 'Missing credentials'; }],
  ['unrelated code with correct message', o => { o.redirect.call.body.code = 'unauthorized'; }],
  ['correct probe reason in wrong field', o => { o.redirect.probe.body.note = ssrf.REASON; o.redirect.probe.body.detail = 'DNS failed'; }],
  ['different denied destination', o => { o.redirect.call.body.message = ssrf.REASON + ': elsewhere'; }],
  ['401 callback with policy body', o => { o.mcp.callback.status = 401; }],
  ['untyped callback summary with incidental reason', o => { o.mcp.callback.body = { note: ssrf.REASON }; }],
  ['authorization is unauthorized even when message quotes policy', o => {
    o.mcp.authorize = { status: 401, body: { code: 'unauthorized', message: ssrf.REASON } }; o.mcp.callback = null;
  }],
  ['unrelated positive receiver request', o => { o.control.hits[0].path = '/unrelated/probe'; }],
  ['unrelated entry replacing the positive receiver in full log', o => { o.loopback_log[0] = 'GET /unrelated'; }],
  ['other request instead of the configured hop', o => { o.redirect.remote_requests[0].path = '/unrelated/hop'; }],
  ['extra metadata traffic', o => { o.mcp.remote_requests.push({ method: 'GET', path: '/unrelated' }); o.mcp.remote_hits++; }],
]);

verdictControls('S-8 unique declared key and document read', discovery, () => discoveryWorked(recorded(discovery.ID)), [
  ['mandatory copy after optional QaKey', o => {
    o.declared_only.result.auth_schemes.push({ name: 'QaKey', type: 'apiKey', location: 'header', required: true });
  }],
  ['mandatory copy before optional QaKey', o => {
    o.optional.result.auth_schemes.unshift({ name: 'QaKey', type: 'apiKey', location: 'header', required: true });
  }],
  ['duplicate optional entry', o => { o.default_optional.result.auth_schemes.push(o.default_optional.result.auth_schemes[0]); }],
  ['conflicting required control', o => { o.required.result.auth_schemes.push({ ...o.required.result.auth_schemes[0], required: false }); }],
  ['string requirement', o => { o.declared_only.result.auth_schemes[0].required = 'false'; }],
  ['other request filtered from document reads', o => { o.optional.requests.push({ method: 'GET', path: '/health' }); o.optional.hits++; }],
  ['wrong method at exact document path', o => { o.optional.requests[0].method = 'POST'; }],
  ['duplicate document read', o => { o.optional.requests.push(o.optional.requests[0]); o.optional.hits++; }],
  ['discovery response for a different local source path', o => {
    o.optional.base_url += '/elsewhere';
    o.optional.result.source_url = o.optional.base_url + '/openapi.json';
  }],
  ['unrelated 401 carrying a proposal', o => { o.optional.status = 401; }],
]);

test('S-4 accepts the complete instruction from the Docker troubleshooting row', () => {
  const o = dockerRun();
  const hint = 'Use http://host.docker.internal:8931. On Linux, the service must listen on 0.0.0.0 or on the Docker bridge, not only on 127.0.0.1.';
  o.legs[1].probe.body.detail = hint;
  o.legs[1].call.body.message = hint;
  assert.equal(docker.decide(o), 'passed');
});

test('S-7 a callback can refuse using already-read metadata', () => {
  const o = refusedRedirect(recorded(ssrf.ID));
  o.mcp.remote_requests = o.mcp.remote_requests.slice(0, 3);
  o.mcp.remote_hits = 3;
  assert.equal(ssrf.decide(o), 'passed');
});

test('S-5 the TLS probe collector retains unrelated traffic during a refused handshake', async t => {
  const { request } = await import('node:https');
  const { makeLocalCa, startLoopbackService } = await import('./local-connectors.mjs');
  const pki = makeLocalCa();
  const service = await startLoopbackService('127.0.0.1', null, { tls: pki });
  t.after(() => service.close());
  const get = (path, ca) => new Promise((resolve, reject) => {
    const req = request(service.origin + path, { ca, agent: false }, res => {
      res.resume();
      res.on('end', () => resolve(res.statusCode));
    });
    req.on('error', reject);
    req.end();
  });
  await get('/outside-window', pki.ca);
  let probePath;
  const journey = { ok: async (_path, { body }) => {
    probePath = body.config.probe_endpoint.path;
    return { id: 'test', config: body.config };
  } };
  const steps = { probe: async () => {
    await assert.rejects(get(probePath), { code: 'UNABLE_TO_VERIFY_LEAF_SIGNATURE' });
    assert.equal(await get('/unrelated', pki.ca), 200);
    return { status: 200, body: { ok: false, detail: 'unable to verify the first certificate' } };
  } };
  const leg = await tls.observeTlsLeg({ journey, steps, key: 'fixture', name: 'without-ca', service });
  assert.deepEqual(leg.hits.map(hit => hit.path), ['/unrelated']);
  assert.equal(leg.receiver_count, 1);
  const o = warned(recorded(tls.ID));
  o.without_ca = leg;
  assert.equal(tls.decide(o), 'failed');
});

test('S-6 receiver records token decision, RPC and returned tools on the same request', async t => {
  const { mcpHandler, receiverTrace, startLoopbackService } = await import('./local-connectors.mjs');
  const decisions = [];
  const handle = signin.guarded(headers => headers.authorization === 'Bearer issued', decisions, mcpHandler());
  const service = await startLoopbackService('127.0.0.1', handle);
  t.after(() => service.close());
  for (const [token, status] of [['different', 401], ['issued', 200]]) {
    const reply = await fetch(service.origin + '/mcp', {
      method: 'POST', headers: { authorization: 'Bearer ' + token, 'content-type': 'application/json' },
      body: JSON.stringify({ id: 1, jsonrpc: '2.0', method: 'tools/list' }),
    });
    assert.equal(reply.status, status);
    const body = await reply.json();
    if (status === 200) assert.deepEqual(body.result.tools.map(tool => tool.name), ['qa_local_echo']);
  }
  assert.deepEqual(decisions, [
    { method: 'POST', path: '/mcp', rpc: 'tools/list', accepted: false },
    { method: 'POST', path: '/mcp', rpc: 'tools/list', accepted: true, tools: ['qa_local_echo'] },
  ]);
  assert.deepEqual(receiverTrace(service.requests), [
    { method: 'POST', path: '/mcp', rpc: 'tools/list' },
    { method: 'POST', path: '/mcp', rpc: 'tools/list' },
  ]);
});

test('S-4 unreachable bridge passes only with the documented Docker instruction', () => {
  const o = dockerRun();
  const [bridge, loopback] = o.legs;
  bridge.probe = structuredClone(loopback.probe);
  bridge.call = structuredClone(loopback.call);
  bridge.hits = [];
  const hint = 'Use http://host.docker.internal:8931. On Linux, the service must listen on 0.0.0.0 or on the Docker bridge, not only on 127.0.0.1.';
  bridge.probe.body.detail = bridge.call.body.message = hint;
  assert.equal(docker.decide(o), 'passed');
  assert.equal(docker.decide(o, 'blocked'), 'failed', 'the documented fallback satisfies the ordinary expectation');
  for (const change of [
    b => { b.hits.push(dockerSeen('m-bridge', 41001, 'call')); },
    b => { b.listen = '127.0.0.1'; },
    b => { b.call.status = 500; },
    b => { b.probe.body.detail = b.call.body.message = 'Database refused the connection'; },
  ]) assert.equal(docker.decide(edit(o, c => change(c.legs[0]))), 'failed');
});

test('S-5 a warning cannot pass a broken Cockpit request', () => {
  const o = warned(recorded(tls.ID));
  const request = { method: 'GET', path: '/v1/connector-templates', outcome: 'finished', status: 200 };
  o.cockpit_warning.network = [request];
  assert.equal(tls.decide(o), 'passed');
  for (const fault of [
    { status: 500 }, { status: 503, path: '/health' }, { status: 404 },
    { status: null, outcome: 'failed' }, { status: 200, outcome: 'failed' }, { outcome: 'pending' },
  ]) {
    const broken = edit(o, c => c.cockpit_warning.network.push({ ...request, ...fault }));
    assert.equal(tls.decide(broken), 'failed', JSON.stringify(fault));
  }
  assert.equal(tls.decide(edit(o, c => { c.cockpit_warning.network = []; })), 'failed');
});

test('S-6 requires an omitted authentication choice, a saved default and a successful code redemption', () => {
  const o = oauthWorked(recorded(signin.ID));
  for (const change of [
    c => { c.none.auth_type_omitted = false; },
    c => { c.none.read_status = 401; },
    c => { c.none.stored_id = 'another-connector'; },
    c => { c.none.auth_type = 'bearer'; },
    c => { delete c.none.auth_type; },
    c => { c.oauth.token_status = 400; },
    c => { delete c.oauth.token_status; },
  ]) assert.equal(signin.decide(edit(o, change)), 'failed');
});

test('S-7 matches the pinned callback HTML and authorize-start response contracts', () => {
  const o = refusedRedirect(recorded(ssrf.ID));
  o.mcp.callback = { status: 400, body: { media_type: 'text/html', result_kind: 'error', heading: 'Sign-in failed' } };
  assert.equal(ssrf.decide(o), 'passed', 'HTML exchange failure');
  for (const body of [
    { code: ssrf.REASON }, { ...o.mcp.callback.body, result_kind: 'success' },
    { ...o.mcp.callback.body, media_type: 'text/plain' }, { ...o.mcp.callback.body, heading: 'Link expired' },
  ]) assert.equal(ssrf.decide(edit(o, c => { c.mcp.callback.body = body; })), 'failed');
  o.mcp.authorize = { status: 502, body: { code: 'mcp_authorization_failed', has_authorization_url: false } };
  o.mcp.callback = null;
  o.mcp.remote_requests = o.mcp.remote_requests.slice(0, 3);
  o.mcp.remote_hits = 3;
  o.mcp.policy_failure.action = 'authorize.failed';
  assert.equal(ssrf.decide(o), 'passed', 'typed authorization-start failure');
  for (const change of [
    c => { c.mcp.authorize.status = 400; },
    c => { c.mcp.authorize.body.code = 'upstream_unreachable'; },
    c => { c.mcp.policy_failure.connector_id = 'another'; },
    c => { c.mcp.policy_failure.action = 'callback.exchange_failed'; },
    c => { c.mcp.policy_failure.error = 'dns_resolution_failed: 127.0.0.1'; },
    c => { c.mcp.policy_failure = null; },
  ]) assert.equal(ssrf.decide(edit(o, change)), 'failed');
});

test('S-6 a wrong, unissued or replayed authorization code receives no token', async t => {
  const log = { authorize: [], token: [] };
  const issuer = await signin.startLocalIssuer('fixture-token', log);
  t.after(() => issuer.close());
  const redeem = async code => {
    const response = await fetch(issuer.origin + '/token', {
      method: 'POST', body: new URLSearchParams({ grant_type: 'authorization_code', code }),
    });
    return { status: response.status, body: await response.json() };
  };
  const invalidGrant = { status: 400, body: { error: 'invalid_grant' } };
  assert.deepEqual(await redeem('unissued'), invalidGrant);
  const browser = await fetch(issuer.origin + '/authorize?' + new URLSearchParams({
    state: 'fixture-state', redirect_uri: 'http://localhost/callback',
  }), { redirect: 'manual' });
  assert.equal(browser.status, 302);
  const code = new URL(browser.headers.get('location')).searchParams.get('code');
  assert.ok(code);
  const wrong = await redeem(code + '-wrong');
  assert.deepEqual(wrong, invalidGrant);
  const receipt = oauthWorked(recorded(signin.ID));
  receipt.oauth.token_status = log.token.at(-1).status;
  assert.equal(signin.decide(receipt), 'failed');
  const success = await redeem(code);
  assert.equal(success.status, 200);
  assert.equal(success.body.access_token, 'fixture-token');
  receipt.oauth.token_status = log.token.at(-1).status;
  assert.equal(signin.decide(receipt), 'passed');
  assert.deepEqual(await redeem(code), invalidGrant);
});

test('S-5 Cockpit collector includes off-origin failures and finishes requests started before the warning', async () => {
  const { EventEmitter } = await import('node:events');
  const context = new EventEmitter();
  const base = 'http://localhost:4100';
  const http = [];
  const finish = tls.recordCockpitNetwork(context, base, http);
  const request = url => {
    const row = { method: () => 'GET', url: () => url };
    context.emit('request', row);
    return row;
  };
  const templates = request(base + '/v1/connector-templates?cursor=private');
  const other = request('http://localhost:4101/image');
  const network = finish();
  context.emit('requestfailed', other);
  context.emit('response', { request: () => templates, status: () => 500 });
  context.emit('requestfinished', templates);
  const rows = await network;
  assert.deepEqual(rows, [
    { origin: base, method: 'GET', path: '/v1/connector-templates', outcome: 'finished', status: 500 },
    { origin: 'http://localhost:4101', method: 'GET', path: '/image', outcome: 'failed', status: null },
  ]);
  assert.deepEqual(http.map(({ method, path, status }) => ({ method, path, status })),
    [{ method: 'GET', path: '/v1/connector-templates', status: 500 }]);
  const o = warned(recorded(tls.ID));
  o.cockpit_warning.network = rows;
  assert.equal(tls.decide(o), 'failed');
});

// Round 6: the Cockpit holds its live event stream open for the whole session.
const ENGINE = 'http://localhost:4100';
const openStream = { origin: ENGINE, method: 'GET', path: tls.LIVE_STREAM_PATH, status: 200, outcome: 'pending',
  content_type: 'text/event-stream; charset=utf-8', events: 1 };
const withStream = () => {
  const o = warned(recorded(tls.ID));
  o.cockpit_warning.engine_origin = ENGINE;
  o.cockpit_warning.network.push(structuredClone(openStream));
  return o;
};
const streamRow = c => c.cockpit_warning.network.find(row => row.path === tls.LIVE_STREAM_PATH);
verdictControls('S-5 open Cockpit event stream counts only after HTTP 200, text/event-stream and one event', tls, withStream, [
  ['event stream answered HTTP 500', c => { Object.assign(streamRow(c), { status: 500, events: 0 }); }],
  ['event stream finished with HTTP 500', c => { Object.assign(streamRow(c), { status: 500, outcome: 'finished', events: 0 }); }],
  ['event stream answered HTTP 503 with an event body', c => { streamRow(c).status = 503; }],
  ['event stream HTTP 200 without any event', c => { streamRow(c).events = 0; }],
  ['event stream event count missing', c => { delete streamRow(c).events; }],
  ['event stream event count not a number', c => { streamRow(c).events = '1'; }],
  ['event stream without a content type', c => { streamRow(c).content_type = null; }],
  ['event stream answered as JSON', c => { streamRow(c).content_type = 'application/json'; }],
  ['event stream content type only contains text/event-stream', c => { streamRow(c).content_type = 'application/x-text/event-stream'; }],
  ['event stream failed after its event', c => { streamRow(c).outcome = 'failed'; }],
  ['event stream without a response', c => { Object.assign(streamRow(c), { status: null, events: 0 }); }],
  ['event stream from another origin', c => { streamRow(c).origin = 'http://localhost:4101'; }],
  ['engine origin not recorded', c => { delete c.cockpit_warning.engine_origin; }],
  ['event stream requested with POST', c => { streamRow(c).method = 'POST'; }],
  ['event stream path with a suffix', c => { streamRow(c).path = tls.LIVE_STREAM_PATH + '/extra'; }],
  ['unknown long-pending non-SSE request', c => { c.cockpit_warning.network.push({ origin: ENGINE, method: 'GET',
    path: '/v1/connector-templates', status: 200, outcome: 'pending', content_type: 'application/json' }); }],
  ['unknown long-pending SSE stream on another path', c => { c.cockpit_warning.network.push({ ...openStream, path: '/v1/other/stream' }); }],
  ['connector templates HTTP 500 beside a healthy stream', c => { c.cockpit_warning.network[0].status = 500; }],
  ['connector templates aborted beside a healthy stream', c => { Object.assign(c.cockpit_warning.network[0], { status: null, outcome: 'failed' }); }],
  ['only the healthy stream was recorded', c => { c.cockpit_warning.network = [streamRow(c)]; c.cockpit_warning.network[0].events = 0; }],
]);

// Round 7: the live stream counts only after a real event, whether it is still open or finished.
test('S-5 a finished event stream without any event fails', () => {
  const o = withStream();
  Object.assign(streamRow(o), { outcome: 'finished', events: 0 });
  assert.equal(tls.decide(o), 'failed');
});

const closedStream = () => {
  const o = withStream();
  streamRow(o).outcome = 'finished';
  return o;
};
verdictControls('S-5 closed Cockpit event stream counts only after a delivered event', tls, closedStream, [
  ['event stream closes after only a keep-alive comment', c => { streamRow(c).events = 0; }],
  ['event stream reconnects and every connection closes after only a keep-alive comment', c => {
    streamRow(c).events = 0;
    c.cockpit_warning.network.push({ ...streamRow(c) });
  }],
  ['event stream closes after its event, a reconnect closes after only a keep-alive comment', c => {
    c.cockpit_warning.network.push({ ...streamRow(c), events: 0 });
  }],
  ['event stream finished with HTTP 500', c => { Object.assign(streamRow(c), { status: 500, events: 0 }); }],
  ['event stream finished with HTTP 500 after an event body', c => { streamRow(c).status = 500; }],
  ['event stream finished with HTTP 204', c => { Object.assign(streamRow(c), { status: 204, events: 0 }); }],
  ['event stream finished with a redirect', c => { Object.assign(streamRow(c), { status: 302, events: 0 }); }],
  ['event stream event count missing', c => { delete streamRow(c).events; }],
  ['event stream event count not paired over CDP', c => { streamRow(c).events = null; }],
  ['event stream finished as JSON', c => { streamRow(c).content_type = 'application/json'; }],
  ['event stream finished without a content type', c => { delete streamRow(c).content_type; }],
  ['event stream finished on another origin', c => { streamRow(c).origin = 'http://localhost:4101'; }],
  ['engine origin not recorded', c => { delete c.cockpit_warning.engine_origin; }],
]);

test('S-5 round 7 controls: the live stream needs a real event, open or closed', () => {
  const stream = (outcome, events, status = 200) => {
    const o = withStream();
    Object.assign(streamRow(o), { outcome, events, status });
    return tls.decide(o);
  };
  assert.equal(stream('pending', 1), 'passed', 'open with at least one event');
  assert.equal(stream('pending', 3), 'passed', 'open with several events');
  assert.equal(stream('finished', 1), 'passed', 'closed after at least one event');
  assert.equal(stream('finished', 0), 'failed', 'closes after only a keep-alive comment');
  assert.equal(stream('pending', 0), 'failed', 'stays open with only keep-alive comments');
  assert.equal(stream('pending', 1, 500), 'failed', 'HTTP 500 while open');
  assert.equal(stream('finished', 0, 500), 'failed', 'HTTP 500 and closed');
});

test('S-5 collector counts the events of a stream that closed during the flow', async () => {
  const { EventEmitter } = await import('node:events');
  const context = new EventEmitter();
  const cdp = new EventEmitter();
  // Chromium refuses to stream a response that already finished loading; its body is still readable.
  const body = { s1: { body: 'event: hello\ndata: {}\n\n', base64Encoded: false },
    s2: { body: Buffer.from(': keepalive\n\n').toString('base64'), base64Encoded: true } };
  const sent = [];
  cdp.send = async (method, { requestId }) => {
    sent.push([method, requestId]);
    if (method === 'Network.streamResourceContent') throw new Error('Request with the provided ID has already finished loading');
    return body[requestId];
  };
  const finish = tls.recordCockpitNetwork(context, ENGINE, [], cdp);
  const rows = [];
  for (const requestId of ['s1', 's2']) {
    const request = { method: () => 'GET', url: () => ENGINE + tls.LIVE_STREAM_PATH };
    context.emit('request', request);
    cdp.emit('Network.requestWillBeSent', { requestId, request: { url: ENGINE + tls.LIVE_STREAM_PATH, method: 'GET' } });
    context.emit('response', { request: () => request, status: () => 200, headers: () => ({ 'content-type': 'text/event-stream' }) });
    cdp.emit('Network.responseReceived', { requestId, response: { status: 200 } });
    await new Promise(resolve => setImmediate(resolve));
    context.emit('requestfinished', request);
  }
  rows.push(...await finish());
  assert.deepEqual(rows.map(row => [row.outcome, row.events]), [['finished', 1], ['finished', 0]]);
  assert.deepEqual(sent, [['Network.streamResourceContent', 's1'], ['Network.getResponseBody', 's1'],
    ['Network.streamResourceContent', 's2'], ['Network.getResponseBody', 's2']]);
  const o = warned(recorded(tls.ID));
  o.cockpit_warning.engine_origin = ENGINE;
  o.cockpit_warning.network = [...o.cockpit_warning.network, rows[0]];
  assert.equal(tls.decide(o), 'passed', 'closed after its hello event');
  o.cockpit_warning.network = [...o.cockpit_warning.network, rows[1]];
  assert.equal(tls.decide(o), 'failed', 'a reconnect that closed after only a keep-alive comment');
});

test('S-5 server-sent event counter dispatches only complete events with data', () => {
  assert.deepEqual(tls.countSseEvents('event: hello\ndata: {"ok":true}\n\n'), { events: 1, rest: '' });
  assert.deepEqual(tls.countSseEvents(': keep-alive\n\n'), { events: 0, rest: '' }, 'a comment is no event');
  assert.deepEqual(tls.countSseEvents('event: hello\n\n'), { events: 0, rest: '' }, 'an event without data is not dispatched');
  assert.deepEqual(tls.countSseEvents('data: a\r\n\r\ndata: b\rdata: c\r\r\n'), { events: 2, rest: '' }, 'CRLF and CR line ends');
  const split = tls.countSseEvents('data: x\r\n\r');
  assert.equal(split.events, 0, 'a CRLF split across chunks waits for its LF');
  assert.deepEqual(tls.countSseEvents(split.rest + '\n'), { events: 1, rest: '' });
  assert.deepEqual(tls.countSseEvents('data: partial'), { events: 0, rest: 'data: partial' }, 'no blank line yet');
  assert.deepEqual(tls.countSseEvents('data: x\r'), { events: 0, rest: 'data: x\r' }, 'a trailing CR waits for its LF');
  assert.deepEqual(tls.countSseEvents('data\n\n'), { events: 1, rest: '' }, 'a bare data field dispatches');
  assert.deepEqual(tls.countSseEvents('database: x\n\n'), { events: 0, rest: '' }, 'another field name is no data');
});

test('S-5 collector reads the open event stream over CDP and leaves other rows unchanged', async () => {
  const { EventEmitter } = await import('node:events');
  const context = new EventEmitter();
  const cdp = new EventEmitter();
  const sent = [];
  cdp.send = async (method, params) => {
    sent.push({ method, params });
    return { bufferedData: Buffer.from('event: hello\ndata: {"ver').toString('base64') };
  };
  const http = [];
  const finish = tls.recordCockpitNetwork(context, ENGINE, http, cdp);
  const request = (url, method = 'GET') => {
    const row = { method: () => method, url: () => url };
    context.emit('request', row);
    return row;
  };
  const respond = (row, status, headers) => context.emit('response', { request: () => row, status: () => status, headers: () => headers });
  const templates = request(ENGINE + '/v1/connector-templates');
  const stream = request(ENGINE + tls.LIVE_STREAM_PATH);
  const quiet = request(ENGINE + tls.LIVE_STREAM_PATH + '?again=1');
  cdp.emit('Network.requestWillBeSent', { requestId: 'other', request: { url: ENGINE + '/v1/connector-templates', method: 'GET' } });
  cdp.emit('Network.requestWillBeSent', { requestId: 's1', request: { url: ENGINE + tls.LIVE_STREAM_PATH, method: 'GET' } });
  cdp.emit('Network.requestWillBeSent', { requestId: 's2', request: { url: ENGINE + tls.LIVE_STREAM_PATH + '?again=1', method: 'GET' } });
  respond(templates, 200, { 'content-type': 'application/json' });
  context.emit('requestfinished', templates);
  respond(stream, 200, { 'content-type': 'text/event-stream' });
  respond(quiet, 200, { 'content-type': 'text/event-stream' });
  cdp.emit('Network.responseReceived', { requestId: 's1', response: { status: 200 } });
  cdp.emit('Network.responseReceived', { requestId: 'other', response: { status: 200 } });
  await new Promise(resolve => setImmediate(resolve));
  cdp.emit('Network.dataReceived', { requestId: 's1', dataLength: 12, data: Buffer.from('sion":1}\n\n').toString('base64') });
  cdp.emit('Network.dataReceived', { requestId: 's1', dataLength: 4 });
  cdp.emit('Network.dataReceived', { requestId: 'other', dataLength: 9, data: Buffer.from('data: x\n\n').toString('base64') });
  assert.deepEqual(sent, [{ method: 'Network.streamResourceContent', params: { requestId: 's1' } }]);
  const rows = await finish();
  assert.deepEqual(rows, [
    { origin: ENGINE, method: 'GET', path: '/v1/connector-templates', outcome: 'finished', status: 200 },
    { origin: ENGINE, method: 'GET', path: tls.LIVE_STREAM_PATH, outcome: 'pending', status: 200, content_type: 'text/event-stream', events: 1 },
    { origin: ENGINE, method: 'GET', path: tls.LIVE_STREAM_PATH, outcome: 'pending', status: 200, content_type: 'text/event-stream', events: 0 },
  ]);
  assert.equal(cdp.listenerCount('Network.dataReceived'), 0, 'CDP listeners detached');
  const o = warned(recorded(tls.ID));
  o.cockpit_warning.engine_origin = ENGINE;
  o.cockpit_warning.network = rows.slice(0, 2);
  assert.equal(tls.decide(o), 'passed', 'open stream with its first event');
  o.cockpit_warning.network = rows;
  assert.equal(tls.decide(o), 'failed', 'a second stream connection without an event');
});

test('S-5 collector counts no stream events when CDP stream rows do not line up', async () => {
  const { EventEmitter } = await import('node:events');
  const context = new EventEmitter();
  const cdp = new EventEmitter();
  cdp.send = async () => ({ bufferedData: Buffer.from('data: hello\n\n').toString('base64') });
  const finish = tls.recordCockpitNetwork(context, ENGINE, [], cdp);
  const stream = { method: () => 'GET', url: () => ENGINE + tls.LIVE_STREAM_PATH };
  context.emit('request', stream);
  context.emit('response', { request: () => stream, status: () => 200, headers: () => ({ 'content-type': 'text/event-stream' }) });
  for (const requestId of ['a', 'b']) {
    cdp.emit('Network.requestWillBeSent', { requestId, request: { url: ENGINE + tls.LIVE_STREAM_PATH, method: 'GET' } });
    cdp.emit('Network.responseReceived', { requestId, response: { status: 200 } });
  }
  await new Promise(resolve => setImmediate(resolve));
  const [row] = await finish();
  assert.equal(row.events, null);
});

test('S-7 correlates the rendered exchange error with the Engine failure for the same operation', async () => {
  const o = refusedRedirect(recorded(ssrf.ID));
  const since = '2026-01-01T00:00:01.000Z', until = '2026-01-01T00:00:02.000Z';
  const event = { module: 'mcp_oauth', ts: since, ...o.mcp.policy_failure };
  const lines = [
    { ...event, ts: '2026-01-01T00:00:00.999Z' }, { ...event, module: 'unrelated' },
    { ...event, connector_id: 'other' }, { ...event, action: 'callback.provider_error' },
  ].map(e => JSON.stringify(e));
  const read = rows => ssrf.readMcpFailure(rows, o.mcp.connector_id, since, until);
  assert.equal(await read(lines), null);
  assert.equal(await read([JSON.stringify(event), JSON.stringify({ ...event, error: 'other failure' })]), null,
    'conflicting failures in one run window cannot identify the cause');
  const page = '<!doctype html><div class="stack" data-testid="auth-result" data-result-kind="error" role="alert">' +
    '<div class="head"><div class="title"><h1 data-sk-slot="auth-heading">Sign-in failed</h1></div></div></div>';
  o.mcp.callback = ssrf.callbackObservation(400, 'text/html; charset=utf-8', page);
  o.mcp.policy_failure = await read([...lines, JSON.stringify(event)]);
  assert.equal(ssrf.decide(o), 'passed');
  for (const fault of [
    { error_class: 'DatabaseError' }, { error: 'private_ip_blocked: elsewhere' },
    { error: 'database failed', note: 'local_target_from_remote_origin: 127.0.0.1' },
  ]) {
    o.mcp.policy_failure = await read([JSON.stringify({ ...event, ...fault })]);
    assert.equal(ssrf.decide(o), 'failed');
  }
  o.mcp.policy_failure = await read([JSON.stringify(event)]);
  for (const [type, content] of [
    ['application/json', page], ['text/html', page.replace('Sign-in failed', 'Link expired')],
    ['text/html', '<!-- ' + page + ' -->'],
    ['text/html', '<div data-testid="auth-result" data-result-kind="error"></div><h1 data-sk-slot="auth-heading">Sign-in failed</h1>'],
    ['text/html', page.replace('data-result-kind="error"', 'data-result-kind="success"')],
  ]) {
    o.mcp.callback = ssrf.callbackObservation(400, type, content);
    assert.equal(ssrf.decide(o), 'failed');
  }
});

test('S-1 within gives each operation the receiver requests it made, including one still in flight', async t => {
  const service = await startLoopbackService('127.0.0.1');
  const other = await startLoopbackService('127.0.0.1');
  t.after(() => Promise.all([service.close(), other.close()]));
  const get = (s, path) => fetch(s.origin + path).then(r => r.text());
  const probe = await within(service.requests, async () => {
    await get(service, '/qa/m/probe');
    // Answered before this request reaches the receiver: the settle time keeps it in this window.
    setTimeout(() => get(service, '/qa/m/late'), 20);
  });
  const call = await within(service.requests, () => get(service, '/qa/m/call'));
  assert.deepEqual(probe.hits.map(h => h.path), ['/qa/m/probe', '/qa/m/late']);
  assert.deepEqual(call.hits.map(h => h.path), ['/qa/m/call']);
  const silent = await within(service.requests, async () => 'no request');
  assert.deepEqual(silent, { result: 'no request', hits: [] });
  const each = await withinEach([service.requests, other.requests], () => get(other, '/qa/x/probe'));
  assert.deepEqual(each.hits.map(h => h.map(r => r.path)), [[], ['/qa/x/probe']]);
});

/** A minimal Engine HTTP double for the GraphQL/MCP journey. `skip` names the probes that answer
 * `ok: true` without contacting their receiver; `sibling` sends every request to `<path>/unrelated`. */
async function startJ3EngineDouble({ skip = [], sibling = false } = {}) {
  const http = await import('node:http');
  const connectors = new Map();
  let rules = [], revision = 0;
  const target = url => sibling ? url + '/unrelated' : url;
  const post = (url, body) => fetch(target(url), { method: 'POST', headers: { 'content-type': 'application/json', connection: 'close' },
    body: JSON.stringify(body) }).then(async r => ({ status: r.status, body: await r.json().catch(() => null) }));
  const handshake = async url => {
    await post(url, { jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-03-26' } });
    await post(url, { jsonrpc: '2.0', method: 'notifications/initialized' });
    return (await post(url, { jsonrpc: '2.0', id: 2, method: 'tools/list' })).body?.result?.tools ?? [];
  };
  const routes = async (method, path, body) => {
    if (path === '/v1/identity/local-session') return [200, { installation_id: 'inst' }, { 'set-cookie': 'qa=1; Path=/' }];
    if (path.endsWith('/v1/cockpit/bootstrap')) return [200, { csrf_token: 'csrf' }];
    if (path.endsWith('/v1/identity/whoami')) return [200, { id: 'owner' }];
    if (path.endsWith('/v1/identity/api-keys')) return [201, { plaintext_key: 'key' }];
    if (path === '/v1/identity/users') return [201, { id: 'reader' }];
    if (path.endsWith('/v1/workspace/approval-rules')) {
      if (method === 'PUT') {
        assert.equal(body.expected_tenant_id, 'tenant');
        assert.equal(body.revision, revision);
        assert.deepEqual(body.adopt, []);
        rules = body.rules; revision++;
      }
      return [200, { tenant_id: 'tenant', revision, rules }];
    }
    if (method === 'DELETE' && path.startsWith('/v1/connectors/')) {
      connectors.delete(path.split('/').pop());
      return [204, null];
    }
    if (method === 'POST' && path === '/v1/connectors') {
      const id = 'c' + connectors.size;
      connectors.set(id, body);
      return [201, { id, auth_type: body.auth_type }];
    }
    const [, id, action] = /^\/v1\/connectors\/([^/]+)\/(.+)$/.exec(path) ?? [];
    const c = connectors.get(id);
    if (!c) return [404, { code: 'not_found' }];
    if (action === 'test') {
      if (!skip.includes(c.driver)) {
        if (c.driver === 'graphql') await post(c.base_url, { query: '{ __typename }', variables: {} });
        else await handshake(c.base_url);
      }
      return [200, { ok: true, status: 200 }];
    }
    if (action === 'call') {
      if (!rules.some(r => r.class === 'egress' && r.area === 'graphql' && r.connector_id === id && r.operation === 'query' && r.mode === 'allow'))
        return [409, { code: 'approval_required', details: { reason: { class: 'egress' } } }];
      const answer = await post(new URL(body.path, c.base_url).href, body.body);
      return [200, { status: answer.status, body: answer.body }];
    }
    if (action === 'mcp/inspect') return [200, { tools: await handshake(c.base_url) }];
    return [404, { code: 'not_found' }];
  };
  const server = http.createServer(async (request, response) => {
    let text = '';
    for await (const chunk of request) text += chunk;
    const [status, json, headers = {}] = await routes(request.method, new URL(request.url, 'http://x').pathname, text ? JSON.parse(text) : null);
    response.writeHead(status, { 'content-type': 'application/json', connection: 'close', ...headers });
    response.end(JSON.stringify(json));
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  return { base: `http://127.0.0.1:${server.address().port}`, close: () => new Promise(r => { server.closeAllConnections(); server.close(r); }) };
}

test('S-1 J3 production journey against an Engine double: a probe without its own receiver request fails', async t => {
  const { execFile } = await import('node:child_process');
  const { promisify } = await import('node:util');
  const journeyFile = new URL('../exploratory/operator-reaches-local-graphql-and-mcp-servers/journey.mjs', import.meta.url);
  const run = async options => {
    const engine = await startJ3EngineDouble(options);
    const dir = mkdtempSync(join(tmpdir(), 'qa9-j3-'));
    try {
      writeFileSync(join(dir, 'qa-commit.txt'), 'c'.repeat(40) + '\n');
      writeFileSync(join(dir, 'launch'), 'secret\n');
      writeFileSync(join(dir, 'release.json'), JSON.stringify({ version: 'v14.11.7' }));
      // One child process at a time.
      await promisify(execFile)(process.execPath, [journeyFile.pathname], { env: { ...process.env,
        QA_BASE: engine.base, QA_RESULTS: dir, QA_LOCAL_LAUNCH: join(dir, 'launch'), QA_FLIP_EXPECTATION: '' } });
      return JSON.parse(readFileSync(join(dir, 'attempt.json'), 'utf8')).attempts[0];
    } finally {
      await engine.close();
      rmSync(dir, { recursive: true, force: true });
    }
  };
  const control = await run();
  assert.equal(control.status, 'passed', control.error ?? control.outcome_readback);
  assert.equal(control.observed.graphql.probe_hits.length, 1);
  assert.equal(control.observed.graphql.call_hits.length, 1);
  for (const [name, options] of Object.entries({
    'GraphQL probe omitted': { skip: ['graphql'] },
    'MCP probe omitted': { skip: ['mcp'] },
    'both probes omitted': { skip: ['graphql', 'mcp'] },
    'all traffic at sibling paths': { sibling: true },
  })) {
    const row = await run(options);
    assert.equal(row.status, 'failed', name + ': ' + (row.error ?? row.outcome_readback));
  }
  const skipped = await run({ skip: ['graphql', 'mcp'] });
  assert.deepEqual([skipped.observed.graphql.probe_hits.length, skipped.observed.mcp.probe_hits.length], [0, 0]);
  assert.equal(skipped.observed.graphql.call_hits.length, 1, 'the later query still reached its receiver');
  assert.ok(skipped.observed.mcp.inspect_hits.length >= 3, 'the later inspection still reached its receiver');
});

for (const [journey, build] of [[toggle, j2Windowed], [servers, j3Windowed]]) {
  test('bug #1447: ' + journey.ID + ' requires explicit consent and exact cleanup', () => {
    const o = build(recorded(journey.ID));
    assert.equal(journey.decide(o), 'passed');
    for (const change of [
      c => { c.denied.status = 200; },
      c => { c.denied.body.code = 'forbidden'; },
      c => { c.denied.body.details.reason.class = 'write'; },
      c => { c.denied_hits.push({ method: 'POST', path: '/leaked' }); },
      c => { c.authorization.status = 403; },
      c => { c.cleanup.status = 409; },
    ]) assert.equal(journey.decide(edit(o, x => change(x.consent))), 'failed');
    assert.equal(journey.decide(edit(o, x => { delete x.consent; })), 'inconclusive');
  });
}

// Owner decision #1447: the #1254 discovery fallback applies to J3, and J5 uses the same check.
const j3Discovery = () => edit(j3Windowed(recorded(servers.ID)), c => {
  for (const window of ['probe_hits', 'inspect_hits']) {
    const path = '/qa/' + c.mcp.marker + '/mcp';
    c.mcp[window] = [
      { method: 'POST', path, body: { method: 'server/discover' } },
      { method: 'POST', path, body: { method: 'initialize' } },
      { method: 'POST', path, body: { method: 'notifications/initialized' } },
      { method: 'GET', path },
      { method: 'POST', path, body: { method: 'tools/list' } },
    ];
  }
});

test('bug #1447: J3 accepts the discovery prefix and either allowed GET completion order', () => {
  const o = j3Discovery();
  assert.equal(servers.decide(o), 'passed');
  for (const window of ['probe_hits', 'inspect_hits']) {
    assert.equal(servers.decide(edit(o, c => { c.mcp[window].push(c.mcp[window].splice(3, 1)[0]); })), 'passed');
    assert.equal(servers.decide(edit(o, c => { c.mcp[window].splice(3, 1); })), 'passed');
  }
});

for (const window of ['probe_hits', 'inspect_hits']) {
  test('bug #1447: J3 rejects extra or misplaced discovery traffic in ' + window, () => {
    const o = j3Discovery();
    for (const [name, change] of Object.entries({
      'duplicate preflight': h => h.unshift(h[0]),
      'late preflight': h => h.push(h.shift()),
      'preflight after initialize': h => h.splice(1, 0, h.shift()),
      'wrong endpoint': h => { h[0].path += '/other'; },
      'query on preflight': h => { h[0].query = '?other=1'; },
      'GET preflight': h => { h[0].method = 'GET'; },
      'unknown RPC': h => { h[0].body.method = 'server/other'; },
      'missing initialize': h => h.splice(1, 1),
      'missing notification': h => h.splice(2, 1),
      'missing tools list': h => h.pop(),
      'reversed handshake': h => { [h[1], h[2]] = [h[2], h[1]]; },
      'GET before initialization': h => h.splice(1, 0, h.splice(3, 1)[0]),
      'GET before notification': h => h.splice(2, 0, h.splice(3, 1)[0]),
      'duplicate GET': h => h.push(h[3]),
      'extra RPC': h => h.push({ ...h[0], body: { method: 'ping' } }),
      'second handshake': h => h.push(...h.slice(1)),
    })) assert.equal(servers.decide(edit(o, c => change(c.mcp[window]))), 'failed', name);
    assert.equal(servers.decide(edit(o, c => { c.mcp[window] = []; })), 'failed');
  });
}

test('bug #1447: J3 discovery still requires exactly the fixture tool', () => {
  const o = j3Discovery();
  for (const tools of [[], [{ name: 'unrelated' }], [...o.mcp.inspect.body.tools, { name: 'extra' }]]) {
    assert.equal(servers.decide(edit(o, c => { c.mcp.inspect.body.tools = tools; })), 'failed');
  }
});

 test('bug #1357: Docker legs require consent before their original call observations', () => {
  const o = dockerRun();
  assert.equal(docker.decide(o), 'passed');
  for (const index of [0, 1]) {
    for (const change of [
      c => { c.denied.status = 200; },
      c => { c.denied_hits.push({ method: 'GET', path: '/leaked' }); },
      c => { c.authorization.status = 403; },
      c => { c.cleanup.status = 409; },
    ]) assert.equal(docker.decide(edit(o, x => change(x.legs[index].consent))), 'failed');
    assert.equal(docker.decide(edit(o, x => { delete x.legs[index].consent; })), 'inconclusive');
    assert.equal(docker.decide(edit(o, x => { x.legs[index].call = consent().denied; })), 'failed');
  }
});
