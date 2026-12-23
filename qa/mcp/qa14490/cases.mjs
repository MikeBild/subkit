import assert from 'node:assert/strict';
export const ids=[
 'mcp-file-picker-counts-multibyte-content-bytes',
 'mcp-file-picker-presents-upload-media-type',
 'mcp-file-resource-read-records-client-source',
];
export const expected=[
 'The MCP resources/list entry of a non-ASCII text file, in the open and in a freshly opened member session, gives its size as the actual byte count of the stored content (more than its character count); the independent member reader downloads the same number of bytes over HTTP.',
 'The MCP resources/list entry of an uploaded CSV file, in the open and in a freshly opened member session, carries the stored text/csv media type and the file name as name and title instead of the generic File template media type; the independent member reader sees the same media type and name over HTTP.',
 'Browsing the MCP picker in the open and in a freshly opened member session records no file.downloaded entry; reading the file through MCP resources/read returns its text and records exactly one file.downloaded entry with request_source mcp attributed to the MCP member, read back by an independent auditor over HTTP.',
];
// Fixtures: non-ASCII text without German characters (the German text audit counts those).
export const multibyte={filename:'qa14490-byte-count.md',content_type:'text/markdown',text:'# Montréal 東京 café'};
export const csv={filename:'qa14490-synthetic-catalog.csv',content_type:'text/csv',text:'city,items\nMontréal,2\nQuébec,5\n'};
export const audited={filename:'qa14490-audit-receipt.md',content_type:'text/markdown',text:'# Synthetic inventory\n\nThree pallets in Montréal.\n'};
// The MCP person and the independent HTTP person are two separate workspace members; the auditor reads the audit log
// (members have no audit:read); only fixtures are written by the owner.
export const mcpPrincipal='member',httpPrincipal='reader',auditPrincipal='auditor';
// The HTTP API names a file 'fid_<uuid>'; a picker URI may carry the bare UUID. Both name the same file.
const fileKey=id=>String(id??'').replace(/^fid_/,'');
export const sameFile=(uri,id)=>typeof uri==='string'&&uri.startsWith('file://')&&fileKey(uri.slice('file://'.length))===fileKey(id);
const bytesOf=text=>Buffer.byteLength(text,'utf8');
const charactersOf=text=>[...text].length;
// Pure verdict over the recorded observations.
export function judge(index,a) {
 try {
  if(index===0) {
   assert.ok(a.bytes>a.characters,'the fixture must have more bytes than characters');
   for(const [session,seen] of [['open',a.picker],['freshly opened',a.reopened]]) {
    assert.equal(seen.listed,true,'the file must appear in the '+session+' session\'s picker');
    assert.notEqual(seen.size,a.characters,'the '+session+' session\'s picker must not present the character count');
    assert.equal(seen.size,a.bytes,'the '+session+' session\'s picker must present the stored byte count');
   }
   assert.equal(a.http.downloaded,a.bytes,'HTTP must download the stored bytes');
   assert.equal(a.http.content,true,'HTTP must download the uploaded text');
  } else if(index===1) {
   for(const [session,seen] of [['open',a.picker],['freshly opened',a.reopened]]) {
    assert.equal(seen.listed,true,'the file must appear in the '+session+' session\'s picker');
    assert.equal(seen.media,csv.content_type,'the '+session+' session\'s picker must advertise the stored media type');
    assert.equal(seen.name,csv.filename,'the '+session+' session\'s picker must name the file');
    assert.equal(seen.title,csv.filename,'the '+session+' session\'s picker must title the file with its name');
   }
   assert.deepEqual(a.http,{content_type:csv.content_type,filename:csv.filename},'HTTP must show the stored media type and name');
  } else {
   assert.equal(a.listed,true,'the file must appear in the picker');
   assert.deepEqual(a.browsed,[],'browsing the picker must not record a download');
   assert.equal(a.read.text,audited.text,'MCP resources/read must return the file text');
   assert.deepEqual(a.after,[{source:'mcp',actor:a.member}],'one MCP read must record exactly one download attributed to MCP and the member');
  }
  return {status:'passed',expected:expected[index],actual:a};
 } catch(error) {return {status:'failed',expected:expected[index],actual:a,diagnostic:error.message};}
}
// I/O through injected ports: Engine HTTP (as a named principal), the MCP resource picker and reads, each in the
// case's open ('same') or a freshly opened ('fresh') session of the MCP member, and the member's id.
export async function exercise(index,{request,download,resources,read,member}) {
 const actual={};
 const upload=fixture=>request('/v1/files/inline',{method:'POST',as:'writer',body:{filename:fixture.filename,content_type:fixture.content_type,content_base64:Buffer.from(fixture.text,'utf8').toString('base64')}});
 const entry=async(session,id)=>(await resources(session)).find(item=>sameFile(item.uri,id))??null;
 try {
  if(index===0) {
   const saved=await upload(multibyte);
   actual.bytes=bytesOf(multibyte.text);actual.characters=charactersOf(multibyte.text);
   const look=async session=>{const item=await entry(session,saved.id);return {listed:Boolean(item),size:item?.size??null};};
   actual.picker=await look('same');
   actual.reopened=await look('fresh');
   const body=await download('/v1/files/'+saved.id+'/content',{as:httpPrincipal});
   actual.http={downloaded:body.length,content:Buffer.from(body).toString('utf8')===multibyte.text};
  } else if(index===1) {
   const saved=await upload(csv);
   const look=async session=>{const item=await entry(session,saved.id);return {listed:Boolean(item),media:item?.mimeType??null,name:item?.name??null,title:item?.title??null};};
   actual.picker=await look('same');
   actual.reopened=await look('fresh');
   const stored=await request('/v1/files/'+saved.id,{as:httpPrincipal});
   actual.http={content_type:stored.content_type??null,filename:stored.filename??null};
  } else {
   const saved=await upload(audited);
   actual.member=member;
   // Every file download of the workspace, matched to this file by id in either form.
   const downloads=async()=>((await request('/v1/audit-log?'+new URLSearchParams({resource_type:'file',action:'file.downloaded',limit:'500'}),{as:auditPrincipal})).items??[])
    .filter(item=>item.action==='file.downloaded'&&sameFile('file://'+item.resource_id,saved.id))
    .map(item=>({source:item.metadata?.request_source??null,actor:item.actor_id??null}));
   const listed=await entry('same',saved.id);
   actual.listed=Boolean(listed);
   await entry('fresh',saved.id);
   actual.browsed=await downloads();
   const content=await read('same',listed?.uri??'file://'+saved.id);
   actual.read={uri:content.uri??null,media:content.mimeType??null,text:content.text??null};
   actual.after=await downloads();
  }
  return judge(index,actual);
 } catch(error) {return {status:error.name==='TimeoutError'||error.cause?.code==='ECONNREFUSED'?'blocked':'failed',expected:expected[index],actual,reason:error.message};}
}
