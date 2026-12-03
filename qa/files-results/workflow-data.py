"""Documented workflow data effects with a second authenticated reader."""
from urllib.parse import urlencode, urlsplit, parse_qsl
from datetime import timedelta

DOC = "apps/engine/src/http/reference/"
SANDBOX = DOC + "sandbox-data-tools.en.md"
FILE = DOC + "reference-files-results-signals.en.md"
QUERY = [["zone", "Zürich + 東京"], ["zone", "A&B"], ["flag", ""]]
SCHEMA = """{
  type: 'object', required: ['units'], properties: {units: {$ref: '#/definitions/count'}},
  definitions: {count: {type: 'integer', minimum: 1}}
}"""
DIFF = {
    "added": [{"id": "D", "units": 3}],
    "removed": [{"id": "C", "units": 8}],
    "updated": [{"key": "B", "before": {"id": "B", "units": 1}, "after": {"id": "B", "units": 2}}],
}

EXPECTED = {
    "query": dict(contract=SANDBOX+":20", effect="URL build and parse preserve ordered repeated Unicode parameters and an empty value."),
    "schema": dict(contract=SANDBOX+":19", effect="A local schema reference accepts the qualifying record and reports rejection of the nonqualifying value at its field."),
    "diff": dict(contract=SANDBOX+":22", effect="Reconciliation by key identifies the exact added, removed and updated records and excludes the unchanged control."),
    "money": dict(contract=SANDBOX+":16", effect="Decimal strings on either side of a threshold remain distinct at magnitudes beyond binary floating-point cent precision."),
    "stats": dict(contract=FILE+":116-121", effect="Sparse execution stats omit empty buckets and retain the observed bucket and counts shown by the full view."),
    "composer": dict(contract=FILE+":16-35", effect="A system account receives 403 person_required without a write, and a human member stages the same synthetic bytes."),
}

EXPRESSIONS = {
    "query": """
const query = [['zone', 'Zürich + 東京'], ['zone', 'A&B'], ['flag', '']];
const built = sk.url.build('https://dispatch.example.test/route', {query});
return {built, query: sk.url.parse(built).query};
""",
    "schema": f"""
const definition = {SCHEMA};
return {{accepted: sk.schema.validate(definition, {{units: 2}}),
         rejected: sk.schema.validate(definition, {{units: 0}})}};
""",
    "diff": """
const before = [{id: 'A', units: 7}, {id: 'B', units: 1}, {id: 'C', units: 8}];
const after = [{units: 7, id: 'A'}, {id: 'B', units: 2}, {id: 'D', units: 3}];
return sk.diff.records(before, after, {key: 'id'});
""",
    "money": """
const threshold = '9007199254740992.01';
return {
  below: sk.money.compare('9007199254740992.00', threshold),
  exact: sk.money.compare('9007199254740992.010', threshold),
  above: sk.money.compare('9007199254740992.02', threshold)
};
""",
    "stats": "return {units: 2};",
}


def query_matches(output):
    external = parse_qsl(urlsplit(output["built"]).query, keep_blank_values=True)
    return output["query"] == QUERY and external == [tuple(pair) for pair in QUERY]


def schema_matches(output):
    accepted, rejected = output["accepted"], output["rejected"]
    return (accepted == {"valid": True, "errors": []} and rejected["valid"] is False
            and [(e["path"], e["keyword"]) for e in rejected["errors"]] == [("/units", "minimum")])


def diff_matches(output):
    return output == DIFF


def money_matches(output):
    return output == {"below": -1, "exact": 0, "above": 1}


def workflow(mode, admin, reader, output, obj, receipts, now):
    launched_at = now()
    status, launched = obj("/v1/executions", admin, {
        "source": "draft", "definition": {"name": "Synthetic " + mode + " workflow",
        "steps": [{"id": "compute", "kind": "transform", "language": "javascript", "expression": EXPRESSIONS[mode]}]},
        "input": {},
    })
    output["launch"] = launched
    execution = launched.get("execution_id")
    if not execution:
        raise RuntimeError(f"Draft execution not admitted: HTTP {status}, {launched.get('code')}")
    receipts[-1]["execution_id"] = execution
    path = "/v1/executions/" + execution
    _, detail = obj(path, reader, expected=200)
    receipts[-1]["execution_id"] = execution
    _, step_list = obj(path+"/steps", reader, expected=200)
    receipts[-1]["execution_id"] = execution
    output.update(execution_id=execution, detail=detail, steps=step_list)
    if detail["status"] != "succeeded" or launched.get("status") != "succeeded":
        return False
    steps = step_list["items"]
    if len(steps) != 1 or steps[0]["status"] != "succeeded":
        return False
    observed = steps[0]["output_preview"]
    if observed != launched.get("output"):
        return False
    if mode != "stats":
        return {"query": query_matches, "schema": schema_matches, "diff": diff_matches, "money": money_matches}[mode](observed)
    floor = launched_at.replace(minute=0, second=0, microsecond=0)
    params = urlencode({"bucket": "hour", "from": (floor-timedelta(hours=1)).strftime("%Y-%m-%dT%H:%M:%SZ"),
                       "to": (floor+timedelta(hours=2)).strftime("%Y-%m-%dT%H:%M:%SZ"), "tz": "UTC"})
    stats = "/v1/stats/executions?"+params
    _, full = obj(stats+"&fill=zero", reader, expected=200)
    _, sparse = obj(stats+"&fill=none", reader, expected=200)
    output.update(full=full, sparse=sparse)
    full_series = full["groups"][0]["buckets"]
    sparse_series = sparse["groups"][0]["buckets"]
    nonempty = [entry for entry in full_series if entry["executions"]]
    return (len(full["groups"]) == len(sparse["groups"]) == 1 and len(full_series) == 3
            and len(nonempty) == 1 and nonempty[0]["executions"] == 1 and sparse_series == nonempty)


def composer(admin, author, reader, output, obj, upload, http, digest, now):
    path = "/v1/chat/composer/attachments"
    _, system = obj("/v1/identity/system-accounts", admin, {"name": "Synthetic dispatch process"}, 201)
    _, key = obj("/v1/identity/api-keys", admin, {
        "owner_kind": "system_account", "owner_id": system["id"], "name": "Synthetic composer caller",
        "scopes": ["conversation:read", "conversation:write"],
        "expires_at": (now()+timedelta(minutes=30)).strftime("%Y-%m-%dT%H:%M:%SZ"),
    }, 201)
    service = key["plaintext_key"]

    def inventory():
        return [f["id"] for f in obj("/v1/files", reader, expected=200)[1]["items"]]

    initial = inventory()
    raw = b"Dispatch manifest 42"
    body = upload("Dispatch manifest.txt", raw)
    denied, error = obj(path, service, body)
    after_denied = inventory()
    accepted, staged = obj(path, author, body)
    _, tray = obj(path, author, expected=200)
    after = inventory()
    output.update(initial=initial, denied={"http": denied, "response": error}, after_denied=after_denied,
                  accepted={"http": accepted, "response": staged}, tray=tray, after=after)
    new_files = set(after)-set(initial)
    if len(new_files) != 1 or accepted != 201:
        return False
    stored, = new_files
    read_status, read_bytes = http("/v1/files/"+stored+"/content", reader)
    output["independent_file"] = {"status": read_status, "sha256": digest(read_bytes)}
    return (denied == 403 and error.get("code") == "person_required" and initial == after_denied
            and len(tray["items"]) == 1 and tray["items"][0]["id"] == staged["id"]
            and read_status == 200 and read_bytes == raw)
