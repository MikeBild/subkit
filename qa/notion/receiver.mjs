import {createServer} from 'node:http';
import {appendFileSync} from 'node:fs';
import {randomUUID} from 'node:crypto';

export const db = 'b0000000-0000-4000-8000-000000000001';
export const otherDb = 'b0000000-0000-4000-8000-000000000002';
export const pageId = 'c0000000-0000-4000-8000-000000000001';
export const secondPageId = 'c0000000-0000-4000-8000-000000000002';
export const blockIds = [1, 2, 3].map((i) => 'd0000000-0000-4000-8000-00000000000' + i);
export const rich = (content) => ({type:'text', text:{content, link:null}, plain_text:content, href:null});
const title = (name) => ({id:'title', type:'title', title:[rich(name)]});
const select = (name) => ({id:'stage', type:'select', select:{id:name.toLowerCase(), name, color:'default'}});
const reference = (value) => ({id:'ref', type:'rich_text', rich_text:[rich(value)]});
const page = (id, name, stage, ref) => ({
  object:'page', id, archived:false, in_trash:false, parent:{type:'database_id',database_id:db},
  properties:{Name:title(name), Stage:select(stage), Reference:reference(ref)},
});
const pages = new Map([
  [pageId, page(pageId, 'Cedar policy for approval', 'Ready', 'CEDAR-42')],
  [secondPageId, page(secondPageId, 'Cedar policy draft', 'Draft', 'CEDAR-43')],
]);
const databases = [{id:otherDb, name:'Cedar Register Archive'}, {id:db, name:'Cedar Register'}]
  .map(({id,name}) => ({object:'database', id, archived:false, title:[rich(name)]}));
const block = (id, type, contents, has_children=false) => ({
  object:'block', id, type, has_children, archived:false, [type]:{rich_text:[rich(contents)], color:'default'},
});
const list = (results, next_cursor=null, type='page_or_database') => ({
  object:'list', results, next_cursor, has_more:next_cursor!==null, type, [type]:{},
});
const error = (status, code, message) => ({object:'error',status,code,message});

if (process.argv[2]) {
  createServer(async (req, res) => {
    const url = new URL(req.url, 'http://127.0.0.1');
    const path = url.pathname;
    const method = req.method;
    const readback = req.headers['x-qa-readback'] === 'yes';
    let body;
    function send(status, payload) {
      appendFileSync('evidence/notion-http.jsonl', JSON.stringify({
        surface:readback?'independent-readback':'engine', method, path, query:Object.fromEntries(url.searchParams),
        version:req.headers['notion-version']??null, authorized:req.headers.authorization==='Bearer '+process.env.QA_NOTION_TOKEN,
        body:body??null, status, code:payload.code??null,
        result_ids:payload.results?.map((item)=>item.id)??(payload.id?[payload.id]:[]), next_cursor:payload.next_cursor??null,
      })+'\n');
      res.writeHead(status, {'content-type':'application/json'});
      res.end(JSON.stringify(payload));
    }
    if (req.headers.authorization !== 'Bearer '+process.env.QA_NOTION_TOKEN)
      return send(401,error(401,'unauthorized','API token is invalid.'));
    if (req.headers['notion-version'] !== '2022-06-28')
      return send(400,error(400,'missing_version','Notion-Version header is required for the tested legacy API contract.'));
    try {
      let raw = '';
      for await (const chunk of req) { raw += chunk; if (raw.length > 100_000) throw new Error('oversize'); }
      body = raw ? JSON.parse(raw) : undefined;
    } catch {
      return send(400,error(400,'invalid_json','Invalid JSON.'));
    }
    if (method==='GET' && path==='/v1/users/me')
      return send(200,{object:'user',id:'a0000000-0000-4000-8000-000000000001',type:'bot',name:'Synthetic Notion bot',bot:{workspace_name:'Synthetic Cedar'}});
    if (method==='POST' && path==='/v1/search') {
      const candidates = [...databases, ...pages.values()];
      const query = (body?.query??'').toLowerCase();
      const results = candidates.filter((hit) => (!body?.filter || hit.object===body.filter.value) &&
        (hit.title??hit.properties?.Name.title)[0].plain_text.toLowerCase().includes(query));
      return send(200,list(results));
    }
    if (method==='POST' && path==='/v1/databases/'+db+'/query') {
      const filter = body?.filter;
      if (filter && (filter.property!=='Stage' || typeof filter.select?.equals!=='string'))
        return send(400,error(400,'validation_error','Invalid select filter.'));
      return send(200,list([...pages.values()].filter((row) => !filter || row.properties.Stage.select.name===filter.select.equals),null,'page'));
    }
    if (method==='POST' && path==='/v1/pages') {
      const name = body?.properties?.Name?.title?.[0]?.text?.content;
      if (body?.parent?.database_id!==db || typeof name!=='string')
        return send(400,error(400,'validation_error','Expected database parent and title.'));
      const created = page(randomUUID(),name,'Draft','');
      created.properties.Stage.select = null;
      created.properties.Reference.rich_text = [];
      pages.set(created.id,created);
      return send(200,created);
    }
    const match = path.match(/^\/v1\/pages\/([a-f0-9-]+)$/);
    if (match && pages.has(match[1])) {
      const value = pages.get(match[1]);
      if (method==='GET') return send(200,value);
      if (method==='PATCH') {
        const stage = body?.properties?.Stage?.select?.name;
        if (typeof body?.properties!=='object' || !['Ready','Draft'].includes(stage))
          return send(400,error(400,'validation_error','Stage.select.name must be Ready or Draft.'));
        value.properties.Stage=select(stage);
        return send(200,value);
      }
    }
    if (method==='GET' && path==='/v1/blocks/'+pageId+'/children') {
      if (url.searchParams.get('start_cursor')===blockIds[1]) {
        return send(200,list([block(blockIds[2],'paragraph','Review deadline')],null,'block'));
      }
      return send(200,list([block(blockIds[0],'heading_2','Decision'),block(blockIds[1],'paragraph','Editorial checklist',true)],blockIds[1],'block'));
    }
    return send(404,error(404,'object_not_found','Synthetic object not found.'));
  }).listen(Number(process.argv[2]),'127.0.0.1');
}
