import {createServer} from 'node:http';
import {existsSync,readFileSync,renameSync,writeFileSync} from 'node:fs';
import graphqlPackage from '/graphql/index.js';

const {buildSchema,graphql}=graphqlPackage;
const schema=buildSchema(`
  scalar DateTime
  type Query {
    teams(first:Int): TeamConnection!
    team(id:String!): Team!
    issue(id:String!): Issue!
  }
  type Mutation { issueUpdate(id:String!,input:IssueUpdateInput!): IssuePayload! }
  input IssueUpdateInput { title:String, description:String, stateId:String }
  type IssuePayload { success:Boolean!, issue:Issue }
  type TeamConnection { nodes:[Team!]! }
  type Team { id:ID!, key:String!, name:String!, cycles(first:Int): CycleConnection!, issues(first:Int,filter:IssueFilter):IssueConnection! }
  type CycleConnection { nodes:[Cycle!]! }
  type Cycle { id:ID!, name:String, startsAt:DateTime!, endsAt:DateTime! }
  input IssueFilter { state:WorkflowStateFilter }
  input WorkflowStateFilter { type:StringComparator }
  input StringComparator { eq:String, in:[String!], nin:[String!] }
  type IssueConnection { nodes:[Issue!]! }
  type Issue { id:ID!, url:String!, identifier:String!, title:String!, description:String, state:WorkflowState!, assignee:User }
  type WorkflowState { id:ID!, name:String!, type:String! }
  type User { id:ID!, name:String! }
`);
const stateById={
  'state-todo':{id:'state-todo',name:'Todo',type:'unstarted'},
  'state-started':{id:'state-started',name:'In Progress',type:'started'},
  'state-done':{id:'state-done',name:'Done',type:'completed'},
  'state-backlog':{id:'state-backlog',name:'Backlog',type:'backlog'},
};
const teamRows=[{id:'team-ops',key:'OPS',name:'Operations'},{id:'team-data',key:'DATA',name:'Data'}];
const makeIssue=(id,team,identifier,title,stateId)=>({id,team,identifier,title,stateId,description:'Synthetic description',assignee:{id:'user-fixture',name:'Fixture Operator'}});
const startingIssues=[
  makeIssue('issue-target','team-ops','OPS-10','Prepare the handoff','state-todo'),
  makeIssue('issue-working','team-ops','OPS-11','Monitor the rollout','state-started'),
  makeIssue('issue-done','team-ops','OPS-12','Archive the checklist','state-done'),
  makeIssue('issue-neighbor','team-data','DATA-11','Review ingestion','state-started'),
];
const store='/tmp/linear-fixture-issues.json';
function saveIssues(rows){
  writeFileSync(store+'.tmp',JSON.stringify(rows),{mode:0o600});
  renameSync(store+'.tmp',store);
}
const readIssues=()=>JSON.parse(readFileSync(store,'utf8'));
if(!existsSync(store)) saveIssues(startingIssues);
const cycles={
  'team-ops':[{id:'cycle-ops-5',name:'Operations 5',startsAt:'2026-11-23T08:00:00.000Z',endsAt:'2026-12-07T08:00:00.000Z'}],
  'team-data':[{id:'cycle-data-8',name:'Data 8',startsAt:'2026-11-24T08:00:00.000Z',endsAt:'2026-12-08T08:00:00.000Z'}],
};
const journal=[];
const view=row=>row?{...row,url:'https://tracker.example.test/issue/'+row.identifier,state:stateById[row.stateId]}:null;
function team(row){
  if(!row)throw Error('Team not found');
  return {...row,cycles:({first=20})=>({nodes:cycles[row.id].slice(0,first)}),
    issues:({first=50,filter})=>({nodes:readIssues().filter(i=>{
      if(i.team!==row.id)return false;
      const spec=filter?.state?.type;
      const type=stateById[i.stateId].type;
      return (!spec?.eq||type===spec.eq)&&(!spec?.in||spec.in.includes(type))&&(!spec?.nin||!spec.nin.includes(type));
    }).slice(0,first).map(view)})};
}
const rootValue={
  teams:({first=50})=>({nodes:teamRows.slice(0,first).map(team)}),
  team:({id})=>team(teamRows.find(item=>item.id===id)),
  issue:({id})=>{
    const result=view(readIssues().find(row=>row.id===id||row.identifier===id));
    if(!result)throw Error('Issue not found');
    return result;
  },
  issueUpdate:({id,input})=>{
    const issues=readIssues();
    const issue=issues.find(row=>row.id===id||row.identifier===id);
    if(!issue||input.stateId&&!stateById[input.stateId])throw Error('Issue or state not found');
    Object.assign(issue,input);
    saveIssues(issues);
    return {success:true,issue:view(issue)};
  },
};
createServer(async(req,res)=>{
  const path=new URL(req.url,'http://fixture').pathname;
  const reply=(status,data)=>res.writeHead(status,{'content-type':'application/json'}).end(JSON.stringify(data));
  if(req.method==='GET'&&path==='/_state')return reply(200,{issues:readIssues(),cycles,journal});

  let text='';
  for await(const chunk of req)text+=chunk;
  let body=null;
  try{body=JSON.parse(text);}catch{}
  const send=(status,result)=>{
    journal.push({path,method:req.method,request:body,body_bytes:Buffer.byteLength(text),
      response:result,status,authorization_present:Boolean(req.headers.authorization)});
    return reply(status,result);
  };
  if(req.method!=='POST'||path!=='/graphql')return send(404,{errors:[{message:'Unknown fixture route'}]});
  if(!body)return send(400,{errors:[{message:'Invalid request JSON'}]});
  if(typeof body.query!=='string')return send(400,{errors:[{message:'Missing GraphQL query'}]});
  const result=await graphql({schema,source:body.query,rootValue,variableValues:body.variables,operationName:body.operationName});
  return send(200,result);
}).listen(8081,'0.0.0.0');
