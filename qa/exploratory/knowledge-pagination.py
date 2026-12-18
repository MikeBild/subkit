"""Run against the isolated subkit-knowledge-boundary-2001 release stack.
QA_RUNTIME must contain origin, a synthetic Cockpit key, and verified release.json.
Use a fresh isolated stack with one tenant and no existing knowledge sources.
Writes sanitized evidence under QA_RUNTIME/evidence. Exits 1 on silent truncation.
"""
import os
import json
import pathlib
import subprocess
import sys
import urllib.request
PIN = __import__("json").loads((__import__("pathlib").Path(__file__).resolve().parents[2] / "qa/coverage/release-pin.json").read_text())

root=pathlib.Path(__file__).parent
rt=pathlib.Path(os.environ['QA_RUNTIME'])
out=rt/'evidence'
out.mkdir(exist_ok=True)
base=(rt/'origin').read_text().strip()
key=(rt/'key').read_text().strip()
def server_page(offset):
    r=urllib.request.Request(base+f'/v1/knowledge-sources?limit=100&offset={offset}',headers={'Authorization':'Bearer '+key})
    with urllib.request.urlopen(r,timeout=20) as response:
        page=json.load(response)
        return dict(offset=offset,total=page['total'],items=len(page['items']),names=[i['name'] for i in page['items'][-1:]])

def run(count, label):
    output = subprocess.check_output(
        ["node", str(root / "knowledge-pagination.mjs"), label, str(count)], text=True,
    )
    return json.loads(output)

report=dict(release=os.environ.get('QA_RELEASE_TAG',PIN['tag']),api_interception=False,fixture='Synthetic list-only rows in disposable release PostgreSQL',
            release_meta={k:v for k,v in json.loads((rt/'release.json').read_text()).items() if k in ('product_commit','engine_image','release_id')},attempts=[])
for label,count in [('boundary-2000',2000),('fresh-a',2001),('fresh-b',2001)]:
    subprocess.run([sys.executable,str(root/'knowledge-pagination-fixture.py'),str(count)],check=True)
    direct=server_page(2000)
    assert direct['total']==count and direct['names']==(['BoundarySource2001'] if count==2001 else [])
    data=run(count,label)
    data['direct_page_2000']=direct
    report['attempts'].append(data)
    (out/'evidence.json').write_text(json.dumps(report,indent=2)+'\n')
    print(label,data['summary'],data['searches'],flush=True)
if any(not attempt["searches"]["BoundarySource2001"]["visible"] and
       not attempt["pagination_controls"] and not attempt["partial_result_messages"]
       for attempt in report["attempts"] if attempt["server_total"] == 2001):
    sys.exit("FAIL: source 2001 is missing without pagination or partial-results notice")
