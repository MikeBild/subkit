import { createServer } from 'node:http';

export async function startAsana(credentials) {
  const users = {
    coordinator: {gid:'301',name:'Alex Kim',email:'coordinator@example.test'},
    collaborator: {gid:'302',name:'Alex Kim',email:'collaborator@example.test'},
  };
  const workspaces = [{gid:'101',name:'East workspace'},{gid:'102',name:'West workspace'}];
  const projects = {'101':[{gid:'201',name:'Operations rollout'}],'102':[{gid:'202',name:'Operations rollout'}]};
  const makeTask = (gid,project,notes) => ({gid,name:'Review launch',notes,projects:[{gid:project}],assignee:null,completed:false});
  const tasks = {'401':makeTask('401','201','East control'),'402':makeTask('402','202','West target')};
  const stories = {'401':[], '402':[]};
  const journal=[];
  const server=createServer(async (request,response)=>{
    const actor=Object.keys(credentials).find(name=>request.headers.authorization==='Bearer '+credentials[name]);
    const url=new URL(request.url,'http://127.0.0.1');
    const path=url.pathname.replace(/^\/api\/1\.0/,'');
    const query=Object.fromEntries(url.searchParams);
    const method=request.method;
    let input;
    try {
      let wire='';
      for await(const chunk of request) wire+=chunk;
      input=wire?JSON.parse(wire):null;
    } catch {input=null;}
    const reply=(status,data)=>{
      journal.push({actor:actor??null,authorizationPresent:Boolean(request.headers.authorization),method,path,query,input,status,data:structuredClone(data)});
      response.writeHead(status,{'content-type':'application/json'}).end(JSON.stringify(status<400?{data}:{errors:[{message:data}]}));
    };
    if(!actor) return reply(401,'Synthetic identity required');
    if(method==='GET'){
      if(path==='/users/me') return reply(200,users[actor]);
      if(path==='/workspaces') return reply(200,workspaces);
      if(path==='/projects'&&projects[query.workspace]) return reply(200,projects[query.workspace]);
      if(path==='/users'&&projects[query.workspace]) return reply(200,Object.values(users));
      if(path==='/tasks'&&query.project) return reply(200,Object.values(tasks).filter(task=>task.projects[0].gid===query.project));
      const route=/^\/tasks\/(\d+)(\/stories)?$/.exec(path);
      if(route&&tasks[route[1]]) return reply(200,route[2]?stories[route[1]]:tasks[route[1]]);
    }
    const task=/^\/tasks\/(\d+)(\/stories)?$/.exec(path);
    if(task&&tasks[task[1]]&&input?.data&&typeof input.data==='object'){
      const id=task[1], data=input.data;
      if(method==='PUT'&&!task[2]){
        if('assignee' in data){
          const assignee=Object.values(users).find(user=>user.gid===data.assignee);
          if(!assignee) return reply(422,'Unknown assignee');
          tasks[id].assignee=assignee;
        }
        if(typeof data.notes==='string') tasks[id].notes=data.notes;
        if(typeof data.completed==='boolean') tasks[id].completed=data.completed;
        return reply(200,structuredClone(tasks[id]));
      }
      if(method==='POST'&&task[2]&&typeof data.text==='string'){
        const story={gid:'story-'+(stories[id].length+1),text:data.text,created_by:users[actor]};
        stories[id].push(story);
        return reply(201,story);
      }
    }
    return reply(422,'Unsupported fixture request or payload');
  });
  await new Promise((resolve,reject)=>server.once('error',reject).listen(0,'127.0.0.1',resolve));
  return {origin:'http://127.0.0.1:'+server.address().port+'/api/1.0', journal, close:()=>server.close()};
}
