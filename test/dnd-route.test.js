const test=require("node:test");
const assert=require("node:assert/strict");
const Module=require("node:module");
const rules=require("../dnd/board");
// Exercise the route handlers without opening a production DB connection.
const routes=[],middleware=[];
const fakeRouter={
  get:(path,fn)=>routes.push({method:"GET",path,fn}),
  post:(path,fn)=>routes.push({method:"POST",path,fn}),
  use:(path,fn)=>middleware.push({path,fn})
};
let map,commitCount,rollbackCount;
const campaign={id:4,name:"Campaign",owner_id:1,invite_code:"a".repeat(36)};
const db={
  async query(sql,args){
    if(sql.includes("SELECT c.* FROM dnd_campaigns")){
      const [uid,cid]=args;return [cid===4&&[1,2].includes(uid)?[campaign]:[]];
    }
    if(sql.includes("SELECT * FROM dnd_maps"))return [args[0]===map.id&&args[1]===4?[{...map}]:[]];
    if(sql.includes("SELECT u.id"))return [[{id:1,name:"DM"},{id:2,name:"Player"}]];
    if(sql.includes("UPDATE dnd_maps")){
      const [state,phase]=args;map={...map,state,phase,revision:map.revision+1};return [{affectedRows:1}];
    }
    throw Error("Unexpected SQL: "+sql);
  },
  async getConnection(){return {...this,beginTransaction:async()=>{},commit:async()=>commitCount++,rollback:async()=>rollbackCount++,release:()=>{}};}
};
const actualLoad=Module._load;
try{
  Module._load=function(request,parent,isMain){
    if(parent?.filename.endsWith("/routes/dnd.js")){
      if(request==="express")return {Router:()=>fakeRouter,json:()=>()=>{}};
      if(request==="../services/db")return db;
    }
    return actualLoad.call(this,request,parent,isMain);
  };
  require("../routes/dnd");
}finally{Module._load=actualLoad;}
const route=(method,path)=>routes.find(r=>r.method===method&&r.path===path).fn;
const mapUrl="/api/campaigns/:campaignId/maps/:mapId";
const actions=route("POST",mapUrl+"/actions");
const get=route("GET",mapUrl);
function request(user,body={},query={}){
  return {session:{user:user?{id:user,role:"admin"}:null},params:{campaignId:"4",mapId:"10"},body,query,method:"POST",get:()=>undefined};
}
function response(){
  return {statusCode:200,payload:null,status(v){this.statusCode=v;return this;},json(v){this.payload=v;return this;},set(){}};
}
function setup(phase="game"){
  const state=rules.newBoard({width:10,height:10,feet:5,grid:"square",diagonal:"equal"});
  rules.apply(state,{type:"place",asset:"player",x:0,y:0},{dm:true,userId:1});
  rules.apply(state,{type:"token",id:state.objects[0].id,name:"Hero",speed:30,initiative:10,ownerId:2},{dm:true,userId:1,members:[1,2]});
  rules.apply(state,{type:"place",asset:"enemy",x:4,y:4},{dm:true,userId:1});
  rules.apply(state,{type:"fog",x:4,y:4,hidden:true},{dm:true,userId:1});
  if(phase==="game")rules.apply(state,{type:"phase",phase:"game"},{dm:true,userId:1});
  map={id:10,campaign_id:4,name:"Map",phase,revision:0,state:JSON.stringify(state)};commitCount=rollbackCount=0;return state;
}
test("authentication and same-origin mutation guard",()=>{
  const guard=middleware[0].fn;
  const noSession=response();guard(request(null),noSession,()=>assert.fail("unauthenticated"));
  assert.equal(noSession.statusCode,401);
  const noHeader=response();guard(request(1),noHeader,()=>assert.fail("missing header"));
  assert.equal(noHeader.statusCode,403);
  let next=false;const req=request(1);req.get=()=>"1";guard(req,response(),()=>next=true);assert.ok(next);
});
test("website admin outside campaign cannot access map; member cannot see design map",async()=>{
  setup("design");await assert.rejects(get(request(999),response()),e=>e.status===404);
  await assert.rejects(get(request(2),response()),e=>e.status===404);
  const r=response();await get(request(1),r);assert.equal(r.payload.dm,true);
});
test("game map projection hides enemy from player and shared display",async()=>{
  const s=setup();
  for(const [uid,q] of [[2,{}],[1,{view:"table"}]]){
    const r=response();await get(request(uid,{},q),r);
    assert.equal(r.payload.dm,false);assert.equal(r.payload.board.objects.length,1);
    assert.ok(!JSON.stringify(r.payload).includes(s.objects[1].id));
  }
});
test("player cannot change phase or edit another token",async()=>{
  const s=setup();await assert.rejects(actions(request(2,{revision:0,action:{type:"phase",phase:"design"}}),response()),e=>e.status===403);
  await assert.rejects(actions(request(2,{revision:0,action:{type:"move",id:s.objects[1].id,x:5,y:4}}),response()),e=>e.status===403);
  assert.equal(commitCount,0);assert.equal(rollbackCount,2);assert.equal(map.revision,0);
});
test("valid update persists and stale revisions are rejected",async()=>{
  const s=setup();const body={revision:0,action:{type:"move",id:s.objects[0].id,x:1,y:0}};
  const r=response();await actions(request(2,body),r);assert.equal(commitCount,1);assert.equal(r.payload.revision,1);
  assert.equal(JSON.parse(map.state).objects[0].x,1);
  await assert.rejects(actions(request(2,body),response()),e=>e.status===409);assert.equal(rollbackCount,1);
  assert.equal(map.revision,1);
});
test("shared display is read-only",async()=>{
  setup();await assert.rejects(actions(request(1,{revision:0,action:{type:"phase",phase:"design"}},{view:"table"}),response()),e=>e.status===403);
  assert.equal(commitCount,0);
});
