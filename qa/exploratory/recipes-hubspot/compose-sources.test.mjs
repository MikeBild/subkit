import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {test} from 'node:test';
import {fileURLToPath} from 'node:url';

const filter=fileURLToPath(new URL('./compose-sources.jq',import.meta.url));
const overlay=services=>JSON.parse(execFileSync('jq',['-e','-f',filter],{input:JSON.stringify({services})}));
const db='postgres:19.0-trixie@sha256:4ea94de574c17f0372722806c949757050fbb1cd7648410fe45d6bba275cc00e';
const node='node:22-bookworm-slim@sha256:e9f565d32859f0cbfb52125eafe8be39390f24dac302dc3cdf566e8ba3ab21ee';
const store='chrislusf/seaweedfs:4.55@sha256:7ca46aeae2f223b37e5d91593c17ab37738eec6df6ab69b48a0487f7643342b9';

test('only the five image references are copied, with their original digests',()=>{
  const services={postgres:{image:db},'secrets-init':{image:db},fixture:{image:node},
    'object-store':{image:store},'object-store-init':{image:store}};
  const expected={};
  for(const [name,service] of Object.entries(services)){
    service.environment={example:'omit'};
    expected[name]={image:(service.image===store?'mirror.gcr.io/':'public.ecr.aws/docker/library/')+service.image};
  }
  assert.deepEqual(overlay(services),{services:expected});
});

test('other services, a changed digest, a swapped image and an unpinned tag stay untouched',()=>{
  assert.deepEqual(overlay({engine:{image:db},other:{image:store},postgres:{image:db.slice(0,-1)+'a'},
    fixture:{image:db},'object-store':{image:store.split('@')[0]}}),{services:{}});
});
