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
    mime = args[args.index('--content-type')+1]
    row = send('/v1/files/batch-create',dict(files=[dict(filename=args[2],content_type=mime,sha256=hashlib.sha256(data).hexdigest(),size_bytes=len(data))]))['files'][0]
    content = data+b'corrupted' if fault == 'bytes' else data
    send(row['upload_url'],content,'PUT','application/octet-stream' if fault == 'mime' else mime)
    send('/v1/files/'+row['id']+'/finalize',dict(sha256=hashlib.sha256(content).hexdigest()))
print('{}')
