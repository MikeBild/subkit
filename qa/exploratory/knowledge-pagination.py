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
import tempfile
import urllib.request
from playwright.sync_api import sync_playwright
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

def candidate_controls(page):
    return page.evaluate("""() => [...document.querySelectorAll('button,a,[role=button],[role=link]')]
      .filter(e=>e.getClientRects().length > 0)
      .map(e=>[e.textContent,e.getAttribute('aria-label'),e.getAttribute('title')].filter(Boolean).join(' ').trim())
      .filter(s=>/next page|previous page|load more|show more|more results|next results/i.test(s))""")

def run(playwright,count,label):
    profile=pathlib.Path(tempfile.mkdtemp(prefix='profile-'+label,dir=rt))
    context=playwright.chromium.launch_persistent_context(str(profile),executable_path='/usr/bin/chromium',
        viewport={"width":1440,"height":900},locale='en-US',headless=True,args=['--no-sandbox'])
    page=context.pages[0]
    errors=[]
    page.on('pageerror',lambda exc:errors.append(str(exc)))
    page.goto(base,wait_until='domcontentloaded')
    page.get_by_test_id('auth-provider-api-key').click()
    input=page.locator('input[name="api_key"]')
    input.fill(key)
    with page.expect_response(lambda r:r.request.method=='POST' and '/v1/identity/login/start' in r.url) as login:
        input.locator('xpath=ancestor::form').locator('button[type="submit"]').click()
    assert login.value.status==302
    input.wait_for(state='hidden')
    page.wait_for_url(lambda url: '/cockpit' in url,timeout=15000)
    page.goto(base+'/cockpit/workflows',wait_until='domcontentloaded')
    skip=page.get_by_test_id('setup-skip')
    workflows=page.get_by_role('heading',name='Workflows',exact=True).first
    skip.or_(workflows).first.wait_for()
    if skip.is_visible():
        skip.click()
        skip.wait_for(state='hidden')
    captured=[]
    def record(res):
        from urllib.parse import urlsplit,parse_qs
        url=urlsplit(res.url)
        if url.path=='/v1/knowledge-sources' and res.request.method=='GET':
            q=parse_qs(url.query)
            d=res.json()
            captured.append(dict(offset=int(q.get('offset',['0'])[0]),limit=int(q.get('limit',['0'])[0]),
                                 total=d['total'],items=len(d['items']),status=res.status,
                                 search_terms=sorted(set(q)&{'q','search','query'})))
    page.on('response',record)
    page.goto(base+'/cockpit/knowledge',wait_until='domcontentloaded')
    bar=page.get_by_test_id('kn-search')
    summary=page.get_by_test_id('kn-sources-summary')
    try: summary.wait_for(timeout=13000)
    except Exception:
        print('Diagnostic',page.url,'offsets:',len(captured),page.locator('body').inner_text()[:650],errors[:3],flush=True)
        raise
    before=summary.inner_text()
    controls=candidate_controls(page)
    view=page.get_by_test_id('knowledge-sources').inner_text()
    warning=[line for line in view.splitlines() if any(word in line.lower() for word in ['partial','truncat','more results','showing first','2,001','2001 sources'])]
    results={}
    for name in ['BoundarySource0101','BoundarySource2000','BoundarySource2001']:
        bar.fill(name)
        if name.endswith('2001'):
            page.get_by_text('No matching records',exact=True).or_(page.get_by_text(name,exact=True)).first.wait_for()
        else:
            page.get_by_text(name,exact=True).wait_for()
        results[name]=dict(visible=page.get_by_text(name,exact=True).count()>0,summary=summary.inner_text(),
                           message='No matching records' if page.get_by_text('No matching records',exact=True).is_visible() else None)
        if label!='boundary-2000' or not name.endswith('2001'):
            page.screenshot(path=str(out/f'{label}-{name[-4:]}.png'))
    after_controls=candidate_controls(page)
    context.close()
    assert captured and all(r['total']==count and r['status']==200 for r in captured)
    assert not errors,errors[:3]
    return dict(profile=label,server_total=count,summary=before,requests=captured,searches=results,
        pagination_controls=controls,search_pagination_controls=after_controls,partial_result_messages=warning)

report=dict(release=os.environ.get('QA_RELEASE_TAG',PIN['tag']),api_interception=False,fixture='Synthetic list-only rows in disposable release PostgreSQL',
            release_meta={k:v for k,v in json.loads((rt/'release.json').read_text()).items() if k in ('product_commit','engine_image','release_id')},attempts=[])
with sync_playwright() as p:
    for label,count in [('boundary-2000',2000),('fresh-a',2001),('fresh-b',2001)]:
        subprocess.run([sys.executable,str(root/'knowledge-pagination-fixture.py'),str(count)],check=True)
        direct=server_page(2000)
        assert direct['total']==count and direct['names']==(['BoundarySource2001'] if count==2001 else [])
        data=run(p,count,label)
        data['direct_page_2000']=direct
        report['attempts'].append(data)
        (out/'evidence.json').write_text(json.dumps(report,indent=2)+'\n')
        print(label,data['summary'],data['searches'],flush=True)
if any(not attempt["searches"]["BoundarySource2001"]["visible"] and
       not attempt["pagination_controls"] and not attempt["partial_result_messages"]
       for attempt in report["attempts"] if attempt["server_total"] == 2001):
    sys.exit("FAIL: source 2001 is missing without pagination or partial-results notice")
