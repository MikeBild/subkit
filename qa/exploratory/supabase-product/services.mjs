import { createHmac, generateKeyPairSync, sign } from 'node:crypto';
import { createServer } from 'node:http';
import { appendFileSync, writeFileSync } from 'node:fs';

const { QA_ISSUER_PORT, QA_GATEWAY_PORT, QA_REST_PORT, QA_REST_SECRET, QA_PROJECT_KEY } = process.env;
const issuer='http://127.0.0.1:'+QA_ISSUER_PORT+'/auth/v1';
const {publicKey,privateKey}=generateKeyPairSync('ec',{namedCurve:'P-256'});
const jwk={...publicKey.export({format:'jwk'}),kid:'fixture-oidc',alg:'ES256'};
const encode=x=>Buffer.from(JSON.stringify(x)).toString('base64url');
const signedPart=(header,claims)=>encode(header)+'.'+encode(claims);
const iat=Math.floor(Date.now()/1000);
const subjects=['16d219a1-243b-4478-93dc-8fa10a1d729b','ab881f31-b28d-4664-a640-34dfdf8bfe6b'];
const tokens=subjects.map(sub=>{
  const part=signedPart({alg:'ES256',kid:jwk.kid},{iss:issuer,aud:'delivery-app',sub,iat,exp:iat+1800,idp:'fixture'});
  return part+'.'+sign('sha256',Buffer.from(part),{key:privateKey,dsaEncoding:'ieee-p1363'}).toString('base64url');
});
const role=signedPart({alg:'HS256'},{role:'product_client',exp:iat+1800});
const gatewayBearer=role+'.'+createHmac('sha256',QA_REST_SECRET).update(role).digest('base64url');
writeFileSync('session.json',JSON.stringify({issuer,subjects,tokens,gatewayBearer}),{mode:0o600});
const identity=createServer((req,res)=>{
  const path=req.url;
  const response=path==='/auth/v1/.well-known/openid-configuration'?{issuer,jwks_uri:issuer+'/.well-known/jwks.json'}:
    path==='/auth/v1/.well-known/jwks.json'?{keys:[jwk]}:null;
  appendFileSync('issuer.jsonl',JSON.stringify({path,status:response?200:404})+'\n');
  res.writeHead(response?200:404,{'content-type':'application/json'});
  res.end(JSON.stringify(response));
});
identity.listen(Number(QA_ISSUER_PORT),'127.0.0.1');
createServer(async(req,res)=>{
  const path=req.url;
  const allowed=['/rest/v1/rpc/ready','/rest/v1/rpc/save_delivery_preference','/rest/v1/rpc/read_delivery_preference'];
  if(!allowed.includes(path)||req.headers.apikey!==QA_PROJECT_KEY||req.headers.authorization!=='Bearer '+gatewayBearer){
    res.writeHead(403,{'content-type':'application/json'});
    res.end('{"code":"fixture_gateway_rejected"}');
    return;
  }
  try {
    const chunks=[];
    for await(const block of req) chunks.push(block);
    const body=Buffer.concat(chunks);
    const upstream=await fetch('http://127.0.0.1:'+QA_REST_PORT+path.slice('/rest/v1'.length),{
      method:req.method,headers:{authorization:req.headers.authorization,'content-type':'application/json'},
      body:body.length?body:undefined,signal:AbortSignal.timeout(10000),
    });
    const payload=await upstream.text();
    appendFileSync('gateway.jsonl',JSON.stringify({
      path,status:upstream.status,request:body.length?JSON.parse(body):null,response:JSON.parse(payload),
    })+'\n');
    res.writeHead(upstream.status,{'content-type':'application/json'});
    res.end(payload);
  } catch {
    res.writeHead(502,{'content-type':'application/json'});
    res.end('{"code":"fixture_gateway_error"}');
  }
}).listen(Number(QA_GATEWAY_PORT),'127.0.0.1');
