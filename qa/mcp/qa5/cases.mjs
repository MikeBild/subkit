import assert from 'node:assert/strict';
import sharp from 'sharp';
export const ids = ['branding-member-fetches-mcp-logo-without-inline-metadata-bytes','chat-mcp-review-keeps-selection-after-http-followup','integration-catalog-category-counts-cover-full-inventory','integration-connector-description-search-reconciles-mcp-detail'];
export const expected = [
 'MCP metadata identifies the saved logo without inline bytes; explicit MCP PNG equals independent HTTP bytes.',
 'The sole selected note remains locked before and after the persisted HTTP follow-up in the same conversation; the excluded note remains readable.',
 'One HTTP row retains north=2 and south=1 category counts, matching independent MCP lists.',
 'Description-only HTTP search returns exactly the target; MCP detail has its ID and full saved description.',
];
export async function judge(index, actual) {
 try {
  const a=actual;
  if(index===0) {
   const bytes=Buffer.from(a.asset.content_base64??'', 'base64');
   assertMetadata(a.meta);
   assert.equal(a.meta.revision,a.revision); assert.equal(a.meta.logos.light,true);
   assert.ok(bytes.length>8);assert.equal(bytes.subarray(0,8).toString('hex'),'89504e470d0a1a0a');
   // Decode pixel data, not just the header: truncated IDAT must fail too.
   const decoded=await sharp(bytes,{failOn:'warning',limitInputPixels:4096*4096}).raw().toBuffer({resolveWithObject:true});
   assert.ok(decoded.info.width>0 && decoded.info.height>0 && decoded.data.length>0);
   assert.deepEqual(bytes,a.http);
   assert.ok(!JSON.stringify(a.meta).includes(a.asset.content_base64));
   assert.ok(!/content_base64|data:image\//.test(JSON.stringify(a.meta)));
  } else if(index===1) {
   for(const chat of [a.before,a.after]) {
    assert.equal(chat.conversation.id,a.id);
    assert.deepEqual(chat.draft.session.intake_item_ids,[a.selected]);
    assert.equal(chat.draft.session.intake_review_locked,true);
   }
   assert.equal(a.after.conversation.id,a.id);assert.equal(a.other.id,a.excluded);assert.equal(a.other.title,a.excludedTitle);
   assert.ok(a.after.messages.some(m=>m.role==='user'&&m.parts.some(p=>p.type==='text'&&p.text===a.message)));
  } else if(index===2) {
   assert.equal(a.page.items.length,1);
   const counts=Object.fromEntries(a.page.categories.filter(c=>['north','south'].includes(c.category)).map(c=>[c.category,c.count]));
   assert.deepEqual(counts,{north:2,south:1});
   assert.deepEqual({north:a.north.length,south:a.south.length},counts);
   for(const category of ['north','south']) assert.deepEqual(a[category].map(item=>item.id).sort(),[...a.fixtureIds[category]].sort());
  } else if(index===3) {
   assert.deepEqual(a.page.items.map(i=>i.id),[a.target]); assert.equal(a.page.total,1);
   assert.deepEqual({id:a.detail.id,description:a.detail.description},{id:a.target,description:a.description});
  } else throw Error('Unknown journey');
  return {status:'passed',expected:expected[index],actual};
 } catch(error) {return {status:'failed',expected:expected[index],actual,diagnostic:error.message};}
}

export async function exercise(index,{request,mcp,pause=ms=>new Promise(resolve=>setTimeout(resolve,ms))}) {
 const post=(path,body)=>request(path,{method:'POST',body,writer:true});
 const seed=(slug,extra)=>post('/v1/connectors',{slug,name:slug,driver:'http',auth_type:'none',environment:'dev',base_url:'https://supplier.example.test/'+slug,...extra});
 let actual={};
 try {
  if(index===0) {
   const before=await request('/v1/tenant/branding');
   // A synthetic 1x1 PNG; the Engine normalizes it before either readback.
   const content_base64='iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAADElEQVR4nGMQ80sGAAFFAMiXBDxvAAAAAElFTkSuQmCC';
   await request('/v1/tenant/branding',{method:'PUT',writer:true,body:{revision:before.revision,display_name:null,subtitle:'QA MCP logo',palette:'teal',logos:{light:{operation:'replace',mime_type:'image/png',content_base64},dark:{operation:'keep'}}}});
   const saved=await request('/v1/tenant/branding');
   actual.revision=saved.revision;
   actual.meta=await mcp('get_tenant_branding',{});
   actual.asset=await mcp('get_tenant_branding_logo',{theme:'light',revision:saved.revision});
   actual.http=await request('/v1/tenant/branding/logo?theme=light&revision='+saved.revision,{binary:true});
  } else if(index===1) {
   const notes=[];
   for(const title of ['Follow-up North','Follow-up South']) notes.push(await post('/v1/intake/items',{title,body:'Synthetic note '+title,category:'handoff',client_request_id:crypto.randomUUID(),captured_at:new Date().toISOString()}));
   const started=await mcp('conversation_start',{message:'Review the selected synthetic note.',intake_item_ids:[notes[0].id]});
   const id=started.conversation_id;
   assert.ok(id,'MCP returns a conversation ID');
   const route='/v1/conversations/'+id;
   for(let tries=0;tries<100;tries++) {
    const chat=await mcp('conversation_get',{conversation_id:id});
    if(chat.status!=='working') break;
    assert.ok(tries<99,'Conversation must settle within 25 seconds');await pause(250);
   }
   actual={id,selected:notes[0].id,excluded:notes[1].id,excludedTitle:'Follow-up South',before:await request(route)};
   actual.message='Please consider the second note as well: '+notes[1].title+' ('+notes[1].id+').';
   await post(route+'/messages',{message:actual.message});
   actual.after=await request(route);actual.other=await request('/v1/intake/items/'+notes[1].id);
  } else if(index===2) {
   actual.fixtureIds={north:[(await seed('qa-summary-first',{category:'north'})).id,(await seed('qa-summary-second',{category:'north'})).id],south:[(await seed('qa-summary-third',{category:'south'})).id]};
   actual.page=await request('/v1/connectors?limit=1');
   actual.north=(await mcp('list_connectors',{category:'north'})).items;
   actual.south=(await mcp('list_connectors',{category:'south'})).items;
  } else if(index===3) {
   actual.description='Synthetic dispatch ledger for the Zephyr observatory';
   actual.target=(await seed('qa-dispatch',{description:actual.description})).id;
   await seed('qa-archive',{description:'Synthetic archived dispatch ledger'});
   actual.page=await request('/v1/connectors?q=Zephyr');
   assert.deepEqual(actual.page.items.map(item=>item.id),[actual.target]);
   assert.equal(actual.page.total,1);
   actual.detail=(await mcp('get_connector',{id:actual.page.items[0].id})).connector;
  }
  return judge(index,actual);
 } catch(error) {
  return {status:error.name==='TimeoutError'||error.cause?.code==='ECONNREFUSED'?'blocked':'failed',expected:expected[index],actual,reason:error.message,diagnostic:error.message};
 }
}

// Metadata is a closed, byte-free contract, including nested fields.
function assertMetadata(meta) {
 const shape={configured:'boolean',revision:'number',display_name:'nullable',subtitle:'nullable',palette:'nullable',logos:{light:'boolean',dark:'boolean'},logo_urls:{light:'nullable',dark:'nullable'},app_icon:'boolean',app_icon_urls:{icon_192:'nullable',icon_512:'nullable'}};
 function check(value,contract) {
  assert.ok(value && typeof value==='object' && !Array.isArray(value));
  assert.deepEqual(Object.keys(value).sort(),Object.keys(contract).sort());
  for(const [key,type] of Object.entries(contract)) {
   if(typeof type==='object') check(value[key],type);
   else if(type==='nullable') assert.ok(value[key]===null || typeof value[key]==='string');
   else assert.equal(typeof value[key],type);
  }
 }
 // The shared Client adds this transport status to unwrapped MCP replies.
 if(Object.hasOwn(meta,'protocol_error')) {assert.equal(meta.protocol_error,false);shape.protocol_error='boolean';}
 check(meta,shape);
 for(const theme of ['light','dark']) endpoint(meta.logo_urls[theme],'logo','theme',theme);
 for(const size of ['192','512']) endpoint(meta.app_icon_urls['icon_'+size],'icon','size',size);
 function endpoint(value,kind,key,selection) {
  if(value===null) return;
  assert.ok(value.startsWith('/v1/tenant/branding/'+kind+'?'),'Branding URL must reference its HTTP endpoint');
  const url=new URL(value,'https://qa.example.test');
  assert.equal(url.pathname,'/v1/tenant/branding/'+kind);
  assert.equal(url.hash,'');
  assert.equal(url.searchParams.get(key),selection);
  assert.equal(url.searchParams.get('revision'),String(meta.revision));
  const allowed=[key,'revision','tenant_context'];
  for(const name of url.searchParams.keys()) {
   assert.ok(allowed.includes(name),'Unexpected branding URL parameter');
   assert.equal(url.searchParams.getAll(name).length,1);
  }
  if(url.searchParams.has('tenant_context')) assert.match(url.searchParams.get('tenant_context'),/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i);
 }
}
