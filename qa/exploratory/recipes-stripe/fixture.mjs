import {createServer} from 'node:http';

const customers=[];
const replays=new Map();
const journal=[];
const charges=[
  {id:'ch_second',object:'charge',amount:250,created:1700000002,currency:'usd',livemode:false},
  {id:'ch_first',object:'charge',amount:150,created:1700000001,currency:'usd',livemode:false},
];
const transactions=Array.from({length:101},(_,i)=>({
  id:'txn_'+(i+1),object:'balance_transaction',amount:i+100,net:i+97,fee:3,currency:'usd',
  status:i===100?'pending':'available',created:1700000200-i,available_on:1700000300,
}));
const invoices=transactions.map((_,i)=>({
  id:'in_'+(i+1),object:'invoice',status:i===100?'open':'paid',
  amount_due:410,amount_remaining:i===100?410:0,customer:'cus_fixture',
}));
createServer(async(req,res)=>{
  const url=new URL(req.url,'http://fixture');
  const path=url.pathname;
  const send=(status,data)=>res.writeHead(status,{'content-type':'application/json'}).end(JSON.stringify(data));
  if(path==='/_state'&&req.method==='GET') return send(200,{customers,charges,transactions,invoices,journal});
  if(path==='/_reset-charges'&&req.method==='POST'){
    if(charges[0].id==='ch_new') charges.shift();
    return send(200,{ok:true});
  }
  if(path==='/_new-charge'&&req.method==='POST'){
    if(charges.length===2) charges.unshift({id:'ch_new',object:'charge',amount:400,created:1700000003,currency:'usd',livemode:false});
    return send(200,charges[0]);
  }
  let body='';
  for await(const chunk of req) body+=chunk;
  const form=Object.fromEntries(new URLSearchParams(body));
  const idem=req.headers['idempotency-key']??null;
  const row={method:req.method,path,query:Object.fromEntries(url.searchParams),form, idempotency_key:idem,
    content_type:req.headers['content-type']??null,authorization_present:Boolean(req.headers.authorization)};
  journal.push(row);
  const reply=(status,data)=>{row.status=status;row.response=data;return send(status,data);};
  const invalid=message=>reply(400,{error:{type:'invalid_request_error',message}});
  if(path==='/v1/customers'&&req.method==='POST'){
    if(!row.content_type?.startsWith('application/x-www-form-urlencoded')||!form.email?.endsWith('@example.invalid')) return invalid('Expected form-encoded synthetic email');
    if(idem&&replays.has(idem)){
      const prior=replays.get(idem);
      if(prior.email!==form.email) return invalid('Idempotency key already used with different parameters');
      return reply(200,prior);
    }
    const customer={id:'cus_'+(customers.length+1),object:'customer',email:form.email,livemode:false};
    customers.push(customer);
    if(idem) replays.set(idem,customer);
    return reply(200,customer);
  }
  if(path.startsWith('/v1/customers/')&&req.method==='GET'){
    const customer=customers.find(c=>c.id===path.split('/').at(-1));
    return customer?reply(200,customer):reply(404,{error:{type:'invalid_request_error',code:'resource_missing'}});
  }
  const source={'/v1/invoices':invoices,'/v1/balance_transactions':transactions,'/v1/charges':charges}[path];
  if(!source||req.method!=='GET')return reply(404,{error:{type:'invalid_request_error',code:'resource_missing'}});
  const q=url.searchParams;
  const limit=Number(q.get('limit')??10);
  if(!Number.isInteger(limit)||limit<1||limit>100)return invalid('Invalid limit');
  const rows=source.filter(item=>!q.has('created[gt]')||item.created>Number(q.get('created[gt]')));
  if(q.has('starting_after')&&q.has('ending_before'))return invalid('Use starting_after or ending_before, not both');
  // Stripe lists are newest first: starting_after pages towards older objects,
  // ending_before returns the newer objects immediately preceding the cursor.
  if(q.has('ending_before')){
    const index=rows.findIndex(item=>item.id===q.get('ending_before'));
    if(index<0)return invalid('Invalid ending_before cursor');
    const begin=Math.max(0,index-limit);
    return reply(200,{object:'list',url:path,has_more:begin>0,data:rows.slice(begin,index)});
  }
  let start=0;
  if(q.has('starting_after')){
    const key=q.get('starting_after');
    const index=rows.findIndex(item=>item.id===key);
    if(index<0)return invalid('Invalid starting_after cursor');
    start=index+1;
  }
  const data=rows.slice(start,start+limit);
  return reply(200,{object:'list',url:path,has_more:start+data.length<rows.length,data});
}).listen(Number(process.env.FIXTURE_LISTEN_PORT??8081),'0.0.0.0');
