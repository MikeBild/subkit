#!/usr/bin/env python3
"""Controlled client for testing receiver assertions, never a product subject."""
import base64
import hashlib
import json
import os
from pathlib import Path
import sys
import urllib.request

args = sys.argv[1:]
root = json.loads((Path.home()/'.subkit/config.json').read_text())['profiles']['qa']['engine_url']
fault = Path(__file__).with_name('fault').read_text().strip()
data = Path(args[2]).read_bytes()


def send(path, body, method='POST', content_type='application/json'):
    payload = body if isinstance(body, bytes) else json.dumps(body).encode()
    req = urllib.request.Request(root+path, data=payload, method=method, headers={'Content-Type':content_type})
    with urllib.request.urlopen(req) as response:
        return json.load(response)


if '--link-to' in args:
    owner = args[args.index('--link-to')+1]
    if ':' not in owner and fault in ('rejected', 'malformed'):
        try:
            send('/v1/files/batch-create' if fault == 'rejected' else '/v1/files/inline',
                 dict(filename=args[2],content_type='text/plain',content_base64=base64.b64encode(data).decode()+'!'))
        except Exception:
            pass
    if ':' not in owner and fault != 'premature':
        sys.exit(2)
    row = send('/v1/files/inline', dict(filename=args[2],content_type='text/plain',content_base64=base64.b64encode(data).decode()))
    if ':' not in owner:
        sys.exit(2)
    kind, identifier = owner.split(':',1)
    send('/v1/files/'+row['id']+'/links',dict(resource_type=kind,resource_id=identifier))
else:
    mime = args[args.index('--content-type')+1] if '--content-type' in args else 'application/octet-stream'
    item = dict(filename=args[2],content_type=mime,sha256=hashlib.sha256(data).hexdigest(),size_bytes=len(data))
    unrelated = dict(filename='unrelated.bin',content_type=mime,sha256=hashlib.sha256(b'hello').hexdigest(),size_bytes=5)
    if fault in ('registration', 'masked-registration'):
        item['content_type'] = 'application/octet-stream'
    if fault == 'unrelated-only':
        item = unrelated
    if fault == 'size':
        item['size_bytes'] = 5
    if fault == 'digest':
        item['sha256'] = hashlib.sha256(b'hello').hexdigest()
    row = send('/v1/files/batch-create',dict(files=[item]))['files'][0]
    if row.get('dedup') and '--no-dedup' not in args:
        with urllib.request.urlopen(root+'/v1/files/'+row['id']) as response:
            json.load(response)
        print('{}')
        sys.exit(0)
    content = data+b'corrupted' if fault == 'bytes' else data
    send(row['upload_url'],content,'PUT','application/octet-stream' if fault == 'mime' else mime)
    if fault != 'no-finalize':
        send('/v1/files/'+row['id']+'/finalize',dict(sha256=hashlib.sha256(content).hexdigest()))
    if fault in ('masked-registration', 'extra-registration'):
        send('/v1/files/batch-create',dict(files=[unrelated]))
print('{}')
