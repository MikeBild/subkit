"""Engine-log check for QA-11 operator-signs-in-to-local-mcp-server-with-oauth-in-cockpit (copied from
operator-connects-local-services-in-cockpit, adapted from
qa/exploratory/branding-wordmark-name-visible/verify-log.py).

Every HTTP call claimed in attempt.json (journey requests and the Cockpit's /v1 requests) must
appear in the Engine log inside the run window with the claimed method, path and status, and every
Cockpit "Test connection" must have its own `connector.invoked` audit entry for that connector.
A missing entry turns a passed or failed verdict into inconclusive, because then the outcome is not
confirmed by the Engine. A connector creation in the log that the journey did not claim is
missing confirmation as well. Writes result.json.
"""
from collections import Counter
import json
import sys
from pathlib import Path
from urllib.parse import urlsplit

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE.parents[1] / 'lib'))
from assertion_proof import assertion_proof


def engine_events(lines, started, finished):
    events, audits = [], []
    for line in lines:
        try:
            event = json.loads(line)
        except json.JSONDecodeError:
            continue
        if not isinstance(event, dict) or not started <= event.get('ts', '') <= finished:
            continue
        if 'status' not in event and 'status_code' in event:
            event['status'] = event['status_code']
        if event.get('action') == 'request.completed':
            events.append({k: event[k] for k in ('ts', 'module', 'action', 'method', 'path', 'status', 'trace_id') if k in event})
        elif event.get('action') == 'connector.invoked':
            audits.append({k: event.get(k) for k in ('ts', 'action', 'resource_id', 'result', 'reason')})
    return events, audits


def missing_calls(claimed, events):
    remaining = list(events)
    missing = []
    for call in claimed:
        key = call['method'], call['path'], call['status']
        for index, event in enumerate(remaining):
            if (event.get('method'), event.get('path'), event.get('status')) == key:
                remaining.pop(index)
                break
        else:
            missing.append(list(key))
    return missing, remaining


def is_create(method, path):
    return method == 'POST' and path.rstrip('/').endswith('/v1/connectors')


def unclaimed_creates(claimed, events):
    """Connector creations in the Engine log that the journey did not claim (must be none)."""
    claimed_count = sum(1 for c in claimed if is_create(c['method'], c['path']) and c['status'] == 201)
    logged = [e for e in events if is_create(e.get('method'), e.get('path', '')) and e.get('status') == 201]
    return logged[claimed_count:]


def missing_invocations(tests, audits):
    available = Counter((a['resource_id'], a['result']) for a in audits)
    missing = []
    for test in tests:
        if not isinstance(test.get('ok'), bool):
            continue
        connector = test['connector_id']
        key = (connector, 'success' if test['ok'] else 'error')
        if available[key]:
            available[key] -= 1
        else:
            missing.append(connector)
    return missing


SIGN_IN_ACTIONS = {('egress_guard', 'blocked'), ('mcp_oauth', 'authorize.failed'), ('audit', 'connector.mcp_authorization_failed'),
                   ('mcp_oauth', 'client.registered'), ('audit', 'connector.mcp_client_registered')}
SIGN_IN_FIELDS = ('ts', 'module', 'action', 'connector_id', 'resource_id', 'connector_slug', 'reason', 'host', 'mode',
                  'error_class', 'error', 'result')


def sign_in_events(lines, started, finished):
    """The Engine's own account of the MCP OAuth sign-in (egress blocks, failed starts, client
    registrations) inside the run window; kept in result.json because the raw log is deleted."""
    kept = []
    for line in lines:
        try:
            event = json.loads(line)
        except json.JSONDecodeError:
            continue
        if not isinstance(event, dict) or not started <= event.get('ts', '') <= finished:
            continue
        if (event.get('module'), event.get('action')) in SIGN_IN_ACTIONS:
            kept.append({k: event[k] for k in SIGN_IN_FIELDS if event.get(k) is not None})
    return kept


def refusal_evidence(receipt, output, timeline):
    """Public attachments for the cells where Connect account returned a refusal."""
    refusals, actual, attachments = [], [], []
    for index, cell in enumerate(receipt['observed']['cells'], 1):
        refusal = cell.get('sign_in_refusal')
        if not refusal:
            continue
        host = cell['cell']['host']
        sign_in = cell['signed_in']
        response = {'host': host, 'saved': cell['saved'], 'sign_in': sign_in, **refusal}
        if readback := cell.get('readback'):
            requested = f"http://{host}:{receipt['observed']['port']}/mcp/oauth"
            # Keep the full address in the private receipt. The public payload verifies the fixture match.
            response['readback'] = {key: readback.get(key) for key in ('status', 'driver', 'auth_type')}
            response['readback']['address_matches_request'] = readback.get('base_url') == requested
        response['test'] = cell.get('test')
        refusals.append(response)
        actual.append(f"Connect account at {host} returned HTTP {sign_in['start']} ({refusal['code']}). "
                      f"The authorization server recorded {sign_in['authorize']} browser sign-ins "
                      f"and {sign_in['code_exchanged']} code exchanges.")
        attachments.append({'kind': 'screenshot', 'path': f'connector-{index}-sign-in.jpg'})
    if not refusals:
        return None

    # The private run keeps the entire Engine log window. Export the connector requests
    # and sign-in events used to confirm these responses, including their trace IDs.
    connector_events = []
    for event in timeline:
        if event['action'] == 'request.completed':
            path = event.get('path', '').split('?', 1)[0]
            if path.partition('/v1/')[2].split('/', 1)[0] != 'connectors':
                continue
            event = {**event, 'path': path}
        connector_events.append(event)
    (output / 'connector-engine.jsonl').write_text(''.join(json.dumps(e) + '\n' for e in connector_events))
    (output / 'sign-in-responses.json').write_text(json.dumps(refusals, indent=2) + '\n')
    # Keep the receiver's chronology and credential kinds. OAuth redirects and query
    # parameters can carry grant material and are unnecessary to establish a request.
    receiver = []
    fields = ('ts', 'kind', 'host', 'local_address', 'method', 'path', 'endpoint', 'rpc',
              'status', 'mode', 'presented', 'serial', 'grant_type')
    for line in (output / 'fixture-requests.jsonl').read_text().splitlines():
        event = json.loads(line)
        entry = {key: event[key] for key in fields if key in event}
        if entry.get('host'):
            authority = urlsplit('//' + entry['host'])
            entry.update(host=authority.hostname, port=authority.port)
        if 'path' in entry:
            entry['path'] = entry['path'].split('?', 1)[0]
        receiver.append(entry)
    # A JSON array can also establish that the receiver recorded zero requests.
    (output / 'receiver-requests.json').write_text(json.dumps(receiver, indent=2) + '\n')
    attachments.extend([{'kind': 'runtime_log', 'path': 'connector-engine.jsonl'},
                        {'kind': 'http_trace', 'path': 'receiver-requests.json'},
                        {'kind': 'api_payload', 'path': 'sign-in-responses.json'}])
    return {'actual': actual, 'attachments': attachments}


def main(source, output):
    receipt = json.loads((output / 'attempt.json').read_text())
    lines = source.read_text(errors='replace').splitlines()
    events, audits = engine_events(lines, receipt['started'], receipt['finished'])
    receipt['engine_sign_in_events'] = sign_in_events(lines, receipt['started'], receipt['finished'])
    timeline = sorted(events + audits + receipt['engine_sign_in_events'], key=lambda event: event['ts'])
    (output / 'engine.jsonl').write_text(''.join(json.dumps(event) + '\n' for event in timeline))
    missing, remaining = missing_calls(receipt['http'], events)
    missing += [['connector.invoked', connector] for connector in missing_invocations(receipt.get('cockpit_tests', []), audits)]
    extra = unclaimed_creates(receipt['http'], events)
    missing += [['unclaimed connector creation', e.get('path')] for e in extra]
    receipt['engine_log_missing'] = missing
    receipt['engine_log_unclaimed'] = [e for e in remaining if e.get('path') != '/ready']
    receipt['engine_log_connector_invocations'] = audits
    verdict = receipt['verdict_before_log_check']
    if missing and verdict in ('passed', 'failed'):
        verdict = 'inconclusive'
    for attempt in receipt['attempts']:
        attempt['source_proof'] = assertion_proof(HERE / 'decide.mjs', '[`C-3 ', output)
        attempt['status'] = verdict
        if verdict == 'failed' and (attempt.get('deviation') or {}).get('row', '').startswith('C-3 '):
            evidence = refusal_evidence(receipt, output, timeline)
            if evidence:
                attempt['finding_evidence'] = evidence
    receipt['status'] = verdict
    (output / 'result.json').write_text(json.dumps(receipt, indent=2) + '\n')
    print(json.dumps({'status': verdict, 'missing': len(missing), 'claimed': len(receipt['http']),
                      'connector_invocations': len(audits)}))


if __name__ == '__main__':
    main(*map(Path, sys.argv[1:]))
