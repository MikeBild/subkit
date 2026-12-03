"""Check QA-12 HTTP, Cockpit and MCP receipts against the signed Engine access log."""
import json

from assertion_proof import assertion_proof


def engine_events(lines, started, finished):
    events, executions = [], set()
    for line in lines:
        try:
            event = json.loads(line)
        except json.JSONDecodeError:
            continue
        if not isinstance(event, dict) or not started <= event.get('ts', '') <= finished:
            continue
        if 'status' not in event and 'status_code' in event:
            event['status'] = event['status_code']
        if event.get('execution_id'):
            executions.add(event['execution_id'])
        if event.get('action') == 'request.completed':
            events.append({k: event[k] for k in ('ts', 'module', 'action', 'method', 'path', 'status', 'trace_id') if k in event})
    return events, executions


def missing_calls(claimed, events):
    remaining = list(events)
    missing = []
    for call in claimed:
        key = call.get('method'), call.get('path'), call.get('status')
        if None in key:
            missing.append(['incomplete request', *key])
            continue
        for index, event in enumerate(remaining):
            if call.get('trace_id') and event.get('trace_id') != call['trace_id']:
                continue
            if (event.get('method'), event.get('path'), event.get('status')) == key:
                remaining.pop(index)
                break
        else:
            missing.append(list(key))
    return missing, remaining


def is_create(method, path):
    return method == 'POST' and (path or '').rstrip('/').endswith('/v1/connectors')


def unclaimed_creates(claimed, events):
    claimed_count = sum(1 for c in claimed if is_create(c['method'], c['path']) and c['status'] == 201)
    logged = [e for e in events if is_create(e.get('method'), e.get('path')) and e.get('status') == 201]
    return logged[claimed_count:]


def is_attention(path):
    route = (path or '').split('?')[0].rstrip('/')
    return route.endswith('/v1/attention') or route.endswith('/v1/attention/snooze') or route.endswith('/v1/attention/unsnooze')


def unsuccessful_calls(receipt, events):
    """Requests the normal flow never answers this way: any server error a surface recorded or the Engine
    logged, and any Cockpit overview refresh or snooze action that did not succeed. Expected refusals
    (the journeys' own 4xx probes over HTTP) are checked by the journeys and stay out of this list."""
    surfaces = [*receipt['http'], *receipt.get('browser', []), *receipt.get('cockpit_actions', []),
                *({'method': 'POST', 'path': '/mcp', 'status': rpc.get('http')} for rpc in receipt.get('mcp', []))]
    cockpit = [*receipt.get('browser', []), *receipt.get('cockpit_actions', [])]
    found = []
    for call in surfaces:
        status = call.get('status')
        if isinstance(status, int) and status >= 500:
            found.append(['unsuccessful request', call.get('method'), call.get('path'), status])
    for call in cockpit:
        status = call.get('status')
        if is_attention(call.get('path')) and isinstance(status, int) and not 200 <= status < 300 and status < 500:
            found.append(['unsuccessful request', call.get('method'), call.get('path'), status])
    for event in events:
        status = event.get('status')
        if isinstance(status, int) and status >= 500:
            entry = ['engine server error', event.get('method'), event.get('path'), status]
            if entry not in found:
                found.append(entry)
    return found


def judge(receipt, events, executions):
    browser = receipt.get('browser', [])
    claims = [*receipt['http'], *browser, *receipt.get('cockpit_actions', [])]
    claims.extend({'method': 'POST', 'path': '/mcp', 'status': rpc['http'], 'trace_id': rpc.get('traceId')}
                  for rpc in receipt.get('mcp', []))
    missing, remaining = missing_calls(claims, events)
    missing.extend(['missing MCP trace', rpc.get('method')] for rpc in receipt.get('mcp', []) if not rpc.get('traceId'))
    if not any(c['path'] == '/v1/identity/login/callback' and 300 <= c['status'] < 400 for c in browser):
        missing.append(['OIDC callback'])
    claimed_runs = {run['execution_id'] for run in receipt.get('runs', [])}
    missing += [['execution_id', e] for e in sorted(claimed_runs - executions)]
    missing += [['unclaimed execution', e] for e in sorted(executions - claimed_runs)]
    missing += [['unclaimed connector creation', e.get('path')] for e in unclaimed_creates(receipt['http'], events)]
    verdict = receipt['verdict_before_log_check']
    if missing and verdict in ('passed', 'failed'):
        verdict = 'inconclusive'
    # A refresh or action that failed on the server is a deviation of the normal flow, confirmed or not.
    if unsuccessful_calls(receipt, events) and verdict in ('passed', 'inconclusive'):
        verdict = 'failed'
    return verdict, missing, [e for e in remaining if e.get('path') != '/ready']


def write_result(source, output, decision, proof_prefix):
    receipt = json.loads((output / 'attempt.json').read_text())
    events, executions = engine_events(source.read_text(errors='replace').splitlines(), receipt['started'], receipt['finished'])
    (output / 'engine.jsonl').write_text(''.join(json.dumps(event) + '\n' for event in events))
    verdict, missing, unclaimed = judge(receipt, events, executions)
    receipt['engine_log_missing'] = missing
    receipt['engine_log_unclaimed'] = unclaimed
    receipt['engine_log_executions'] = sorted(executions)
    receipt['unsuccessful_requests'] = unsuccessful_calls(receipt, events)
    for attempt in receipt['attempts']:
        attempt['source_proof'] = assertion_proof(decision, proof_prefix, output)
        attempt['status'] = verdict
    receipt['status'] = verdict
    (output / 'result.json').write_text(json.dumps(receipt, indent=2) + '\n')
    print(json.dumps({'status': verdict, 'missing': len(missing), 'claimed': sum(len(receipt.get(surface, [])) for surface in ('http', 'browser', 'mcp', 'cockpit_actions')), 'executions': len(executions)}))
