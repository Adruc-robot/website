const test=require("node:test");
const assert=require("node:assert/strict");
const {newBoard,apply,project,route,neighbors}=require("../dnd/board");
const dm={dm:true,userId:1,members:[1,2,3]},player={dm:false,userId:2};
const fresh=(overrides={})=>newBoard({width:12,height:12,grid:"square",diagonal:"equal",feet:5,...overrides});
function place(s,asset,x,y){apply(s,{type:"place",asset,x,y},dm);return s.objects.at(-1);}
function hero(s,x,y,speed=30){const t=place(s,"player",x,y);apply(s,{type:"token",id:t.id,ownerId:2,name:"Hero",speed,initiative:10},dm);return t;}
function game(s,initiative=true){apply(s,{type:"phase",phase:"game"},dm);if(initiative)apply(s,{type:"start"},dm);}
function move(s,t,x,y,ctx=player){return apply(s,{type:"move",id:t.id,x,y},ctx);}

test("settings are validated and the sample stays inside even a small map",()=>{
  assert.throws(()=>fresh({width:61}),/Map size/);
  assert.throws(()=>fresh({grid:"triangle"}),/Invalid grid/);
  const s=fresh({width:5,height:5,sample:true});
  assert.ok(s.objects.length>0);
  assert.ok(s.objects.every(o=>o.x>=0&&o.x<5&&o.y>=0&&o.y<5));
});
test("only a campaign DM edits assets, settings and fog",()=>{
  const s=fresh();
  for(const a of [{type:"place",asset:"tree",x:1,y:1},{type:"phase",phase:"game"},{type:"fogAll",hidden:true}])
    assert.throws(()=>apply(s,a,player),/Only the DM/);
  assert.throws(()=>place(s,"constructor",1,1),/Unknown asset/);
});
test("terrain replaces terrain, obstacles block token placement, bounds are enforced",()=>{
  const s=fresh();place(s,"grass",2,2);place(s,"rubble",2,2);
  assert.equal(s.objects.length,1);place(s,"wall",3,3);
  assert.throws(()=>hero(s,3,3),/occupied/);assert.throws(()=>place(s,"tree",-1,0),/outside/);
  const t=hero(s,1,1);
  assert.throws(()=>apply(s,{type:"token",id:t.id,name:"Hero",speed:30,initiative:3,ownerId:999},dm),/belong/);
});
test("resize refuses to discard assets, design phase refuses player movement",()=>{
  const s=fresh();const t=hero(s,11,11);
  assert.throws(()=>apply(s,{type:"settings",width:5,height:5,grid:"hex",diagonal:"equal",feet:5},dm),/outside/);
  assert.throws(()=>move(s,t,10,11),/Game phase/);
});
test("square equal, alternating and orthogonal movement costs",()=>{
  for(const [diagonal,cost] of [["equal",15],["alternating",20],["orthogonal",30]]){
    const s=fresh({diagonal});const t=hero(s,1,1);
    assert.equal(route(s,t,4,4).cost,cost);
  }
});
test("alternating diagonal parity persists across split moves",()=>{
  const s=fresh({diagonal:"alternating"});const t=hero(s,0,0);game(s);
  move(s,t,1,1);assert.equal(t.spent,5);assert.equal(t.diagonals,1);
  move(s,t,2,2);assert.equal(t.spent,15);
});
test("movement cannot cut blocked corners or enter an occupied square",()=>{
  const s=fresh();const t=hero(s,0,0);place(s,"wall",1,0);place(s,"tree",0,1);game(s);
  assert.throws(()=>move(s,t,1,1),/No legal route/);
  assert.throws(()=>move(s,t,1,0),/No legal route/);
});
test("difficult terrain doubles cost; search finds an alternate legal path",()=>{
  const s=fresh({diagonal:"orthogonal"});const t=hero(s,0,0);place(s,"rubble",1,0);
  assert.equal(route(s,t,1,0).cost,10);
  place(s,"wall",2,0);
  assert.equal(route(s,t,3,0).cost,25);
});
test("hex neighbors follow row parity and all six cost one cell",()=>{
  const s=fresh({grid:"hex"});const t=hero(s,5,5);
  assert.deepEqual(neighbors(s,5,5),[[4,5],[6,5],[5,4],[6,4],[5,6],[6,6]]);
  for(const [x,y] of neighbors(s,5,5))assert.equal(route(s,t,x,y).cost,5);
});
test("initiative ordering, ownership, turn budgets, and reset on next round",()=>{
  const s=fresh();const t=hero(s,0,0,10),e=place(s,"enemy",8,8);
  game(s);assert.equal(s.initiative.order[0],t.id);
  assert.throws(()=>move(s,e,7,8),/do not control/);
  move(s,t,2,0);assert.equal(t.spent,10);
  assert.throws(()=>move(s,t,3,0),/No legal route/);
  apply(s,{type:"next"},player);
  assert.throws(()=>move(s,t,1,0),/not this token's turn/);
  assert.throws(()=>apply(s,{type:"next"},player),/not your turn/);
  apply(s,{type:"next"},dm);
  assert.equal(s.initiative.round,2);assert.equal(t.spent,0);
  move(s,t,3,0);assert.equal(t.spent,5);
});
test("DM can explicitly override distance and turn, but not blocked destination",()=>{
  const s=fresh();const t=hero(s,0,0,0),e=place(s,"enemy",1,2);place(s,"wall",4,4);game(s);
  assert.throws(()=>apply(s,{type:"move",id:e.id,x:4,y:4,override:true},dm),/blocked/);
  apply(s,{type:"move",id:e.id,x:11,y:11,override:true},dm);assert.equal(e.x,11);
  assert.throws(()=>apply(s,{type:"move",id:t.id,x:2,y:0,override:true},player),/No legal route/);
});
test("fog projection removes hidden enemy details and initiative entries",()=>{
  const s=fresh();const t=hero(s,0,0),e=place(s,"enemy",3,3);place(s,"tree",4,4);
  apply(s,{type:"fog",x:3,y:3,hidden:true},dm);
  apply(s,{type:"fog",x:4,y:4,hidden:true},dm);game(s);
  const visible=project(s,{dm:false,userId:2});
  assert.deepEqual(visible.objects.map(o=>o.id),[t.id]);
  assert.deepEqual(visible.initiative.order,[t.id]);
  assert.equal(visible.objects[0].ownerId,2);
  assert.ok(!JSON.stringify(visible).includes(e.id));
  assert.equal(project(s,{dm:true,userId:1}).objects.length,3);
  assert.equal(project(s,{dm:true,userId:1,table:true}).objects[0].ownerId,null);
  assert.throws(()=>move(s,t,3,3),/No legal route/);
});
test("free exploration does not consume turn allowance; switching to design resets initiative",()=>{
  const s=fresh();const t=hero(s,0,0,5);game(s,false);
  move(s,t,10,10);assert.equal(t.spent,0);
  apply(s,{type:"start"},dm);apply(s,{type:"phase",phase:"design"},dm);
  assert.equal(s.initiative.round,0);
});
test("closed doors block and the DM can toggle them",()=>{
  const s=fresh();const t=hero(s,1,1),d=place(s,"door",2,1);game(s);
  assert.throws(()=>move(s,t,2,1),/No legal route/);
  apply(s,{type:"door",id:d.id},dm);move(s,t,2,1);assert.equal(t.spent,5);
});
