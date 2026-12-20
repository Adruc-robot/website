// Server-authoritative tabletop rules. Coordinates are integer (column,row).
const { randomUUID } = require("node:crypto");
const ASSETS = Object.freeze({
  grass: {label:"Grass", kind:"terrain", cost:1},
  road: {label:"Path", kind:"terrain", cost:1},
  stone: {label:"Stone floor", kind:"terrain", cost:1},
  rubble: {label:"Rubble", kind:"terrain", cost:2},
  brush: {label:"Thicket", kind:"terrain", cost:2},
  water: {label:"Water", kind:"terrain", blocked:true},
  tree: {label:"Tree", kind:"object", blocked:true},
  rock: {label:"Boulder", kind:"object", blocked:true},
  wall: {label:"Wall", kind:"object", blocked:true},
  door: {label:"Closed door", kind:"object", blocked:true},
  openDoor: {label:"Open door", kind:"object"},
  chest: {label:"Chest", kind:"object", blocked:true},
  barrel: {label:"Barrel", kind:"object", blocked:true},
  player: {label:"Player", kind:"token"},
  npc: {label:"NPC", kind:"token"},
  enemy: {label:"Enemy", kind:"token"}
});
class RuleError extends Error {
  constructor(message, status=400) { super(message); this.status=status; }
}
function check(condition, message, status=400) { if (!condition) throw new RuleError(message,status); }
const int=(v,min,max)=>Number.isInteger(v)&&v>=min&&v<=max;
const name=(v,max=100)=>typeof v==="string"&&v.trim().length>0&&v.trim().length<=max;
const key=(x,y)=>x+","+y;
const asset=(v)=>typeof v==="string"&&Object.hasOwn(ASSETS,v)?ASSETS[v]:null;
const isToken=(t)=>asset(t.asset)?.kind==="token";
const bounds=(s,x,y)=>int(x,0,s.width-1)&&int(y,0,s.height-1);
function settings(input) {
  check(int(input.width,5,60)&&int(input.height,5,60),"Map size must be 5–60 cells in each direction.");
  check(["square","hex"].includes(input.grid),"Invalid grid.");
  check(["equal","alternating","orthogonal"].includes(input.diagonal),"Invalid diagonal rule.");
  check(int(input.feet,1,30),"Cell distance must be 1–30 feet.");
  return {width:input.width,height:input.height,grid:input.grid,diagonal:input.diagonal,feet:input.feet};
}
function newBoard(input) {
  const s={...settings(input),phase:"design",objects:[],fog:[],initiative:{order:[],index:0,round:0},};
  if(input.sample===true) {
    for(let x=1;x<Math.min(s.width-1,9);x++) s.objects.push({id:randomUUID(),asset:"road",x,y:2});
    for(const [a,x,y] of [["tree",1,1],["tree",3,1],["rock",4,3],["wall",5,1],["wall",5,2],["rubble",3,3],["player",1,3],["enemy",s.width-2,s.height-2]]) {
      if(!bounds(s,x,y)||s.objects.some(t=>t.x===x&&t.y===y&&asset(t.asset).kind===asset(a).kind)) continue;
      const item={id:randomUUID(),asset:a,x,y};
      if(isToken(item)) Object.assign(item,{name:ASSETS[a].label,ownerId:null,speed:30,initiative:0,spent:0,diagonals:0});
      s.objects.push(item);
    }
  }
  return s;
}
function occupied(s,x,y,except) {
  return s.objects.some(o=>o.id!==except&&o.x===x&&o.y===y&&(asset(o.asset).blocked||isToken(o)));
}
function terrainCost(s,x,y) {
  return Math.max(1,...s.objects.filter(o=>o.x===x&&o.y===y).map(o=>asset(o.asset).cost||1));
}
function neighbors(s,x,y) {
  if(s.grid==="hex") {
    const offset=y%2 ? 1 : -1;
    return [[x-1,y],[x+1,y],[x,y-1],[x+offset,y-1],[x,y+1],[x+offset,y+1]];
  }
  const result=[[x-1,y],[x+1,y],[x,y-1],[x,y+1]];
  if(s.diagonal!=="orthogonal") result.push([x-1,y-1],[x+1,y-1],[x-1,y+1],[x+1,y+1]);
  return result;
}
// Dijkstra over position and the parity of already-taken diagonals. Alternating
// 5/10 costs carry across moves in the same initiative turn.
function route(s,t,x,y,{player=false,budget=Infinity}={}) {
  if(!bounds(s,x,y)) return null;
  const blocked=new Set(), difficult=new Map(), fog=new Set(player?s.fog:[]);
  for(const o of s.objects) {
    if(o.id!==t.id&&(asset(o.asset).blocked||isToken(o))) blocked.add(key(o.x,o.y));
    if(asset(o.asset).cost>1) difficult.set(key(o.x,o.y),asset(o.asset).cost);
  }
  const free=(a,b)=>bounds(s,a,b)&&!blocked.has(key(a,b))&&!fog.has(key(a,b));
  if(!free(x,y)) return null;
  const start={x:t.x,y:t.y,cost:0,d:t.diagonals||0};
  const queue=[start], best=new Map();
  const stateKey=p=>key(p.x,p.y)+":"+(p.d%2);
  best.set(stateKey(start),0);
  while(queue.length) {
    queue.sort((a,b)=>b.cost-a.cost);
    const p=queue.pop();
    if(best.get(stateKey(p))!==p.cost) continue;
    if(p.x===x&&p.y===y) return {cost:p.cost,diagonals:p.d};
    for(const [nx,ny] of neighbors(s,p.x,p.y)) {
      if(!free(nx,ny)) continue;
      const diagonal=s.grid==="square"&&nx!==p.x&&ny!==p.y;
      // No cutting corners around blocked cells.
      if(diagonal&&(!free(nx,p.y)||!free(p.x,ny))) continue;
      const step=s.feet*(diagonal&&s.diagonal==="alternating"&&p.d%2?2:1)*(difficult.get(key(nx,ny))||1);
      const next={x:nx,y:ny,cost:p.cost+step,d:p.d+(diagonal?1:0)};
      if(next.cost>budget||next.cost>=(best.get(stateKey(next))??Infinity)) continue;
      best.set(stateKey(next),next.cost);
      queue.push(next);
    }
  }
  return null;
}
function resetTurn(s) {
  const t=s.objects.find(o=>o.id===s.initiative.order[s.initiative.index]);
  if(t) {t.spent=0;t.diagonals=0;}
}
function apply(s,a,context) {
  check(a&&typeof a.type==="string","Invalid board action.");
  const {dm,userId,members=[]}=context;
  const design=()=>{check(dm,"Only the DM can edit maps.",403);check(s.phase==="design","Switch to design phase first.",409);};
  const dmOnly=()=>check(dm,"Only the DM can do this.",403);
  const item=()=>{const t=s.objects.find(o=>o.id===a.id);check(t,"Asset not found.",404);return t;};
  const cell=()=>check(bounds(s,a.x,a.y),"Cell is outside the map.");
  switch(a.type) {
    case "place": {
      design();cell();const def=asset(a.asset);check(def,"Unknown asset.");
      check(s.objects.length<5000,"Map asset limit reached.");
      if(def.kind==="terrain") {
        check(!def.blocked||!s.objects.some(o=>o.x===a.x&&o.y===a.y&&isToken(o)),"A token occupies that cell.");
        s.objects=s.objects.filter(o=>!(o.x===a.x&&o.y===a.y&&asset(o.asset).kind==="terrain"));
      } else {
        check(!s.objects.some(o=>o.x===a.x&&o.y===a.y&&(asset(o.asset).kind!=="terrain"||(def.kind==="token"&&asset(o.asset).blocked))),"Cell is occupied.");
      }
      const t={id:randomUUID(),asset:a.asset,x:a.x,y:a.y};
      if(def.kind==="token") Object.assign(t,{name:def.label,ownerId:null,speed:30,initiative:0,spent:0,diagonals:0});
      s.objects.push(t); break;
    }
    case "moveAsset": {
      design();cell();const t=item(),def=asset(t.asset);
      if(t.x===a.x&&t.y===a.y) break;
      if(def.kind==="terrain") {
        check(!def.blocked||!s.objects.some(o=>o.x===a.x&&o.y===a.y&&isToken(o)),"A token occupies that cell.");
        s.objects=s.objects.filter(o=>!(o.id!==t.id&&o.x===a.x&&o.y===a.y&&asset(o.asset).kind==="terrain"));
      } else check(!s.objects.some(o=>o.id!==t.id&&o.x===a.x&&o.y===a.y&&(asset(o.asset).kind!=="terrain"||(isToken(t)&&asset(o.asset).blocked))),"Cell is occupied.");
      t.x=a.x;t.y=a.y;break;
    }
    case "delete": { design();const t=item();s.objects=s.objects.filter(o=>o.id!==t.id);break; }
    case "token": {
      design();const t=item();check(isToken(t),"Not a token.");
      check(name(a.name,40)&&int(a.speed,0,300)&&int(a.initiative,-30,100),"Invalid token details.");
      check(a.ownerId===null||members.includes(a.ownerId),"Owner must belong to this campaign.");
      Object.assign(t,{name:a.name.trim(),speed:a.speed,initiative:a.initiative,ownerId:a.ownerId});break;
    }
    case "settings": {
      design();const next=settings(a);
      check(s.objects.every(o=>bounds(next,o.x,o.y)),"Remove assets outside the new map size first.");
      Object.assign(s,next);s.fog=s.fog.filter(k=>bounds(s,...k.split(",").map(Number)));break;
    }
    case "phase": {
      dmOnly();check(["game","design"].includes(a.phase),"Unknown phase.");
      if(s.phase!==a.phase) {
        s.phase=a.phase;s.initiative={order:[],index:0,round:0};
        s.objects.filter(isToken).forEach(t=>{t.spent=0;t.diagonals=0;});
      }
      break;
    }
    case "fog": {
      dmOnly();cell();const cells=new Set(s.fog),k=key(a.x,a.y);
      if(a.hidden===true) cells.add(k);else cells.delete(k);
      s.fog=[...cells];break;
    }
    case "fogAll": {
      dmOnly();s.fog=[];
      if(a.hidden===true) for(let y=0;y<s.height;y++) for(let x=0;x<s.width;x++) s.fog.push(key(x,y));
      break;
    }
    case "door": {
      dmOnly();const t=item();check(["door","openDoor"].includes(t.asset),"Not a door.");
      t.asset=t.asset==="door"?"openDoor":"door";break;
    }
    case "start": {
      dmOnly();check(s.phase==="game","Switch to game phase.");
      const ordered=s.objects.filter(isToken).sort((a,b)=>b.initiative-a.initiative||a.id.localeCompare(b.id));
      check(ordered.length,"Place at least one token.");
      s.initiative={order:ordered.map(t=>t.id),index:0,round:1};
      ordered.forEach(t=>{t.spent=0;t.diagonals=0;});break;
    }
    case "end": {
      dmOnly();s.initiative={order:[],index:0,round:0};break;
    }
    case "next": {
      check(s.phase==="game"&&s.initiative.round>0,"Initiative is not active.");
      const t=s.objects.find(o=>o.id===s.initiative.order[s.initiative.index]);
      check(dm||t?.ownerId===userId,"It is not your turn.",403);
      s.initiative.index++;
      if(s.initiative.index>=s.initiative.order.length){s.initiative.index=0;s.initiative.round++;}
      resetTurn(s);break;
    }
    case "move": {
      check(s.phase==="game","Game phase is not active.",409);cell();const t=item();
      check(isToken(t),"Only tokens can move during play.");
      check(dm||t.ownerId===userId,"You do not control this token.",403);
      const active=s.initiative.round>0;
      // DM override is explicit; normal DM movement obeys initiative and rules.
      if(dm&&a.override===true){check(!occupied(s,a.x,a.y,t.id),"Destination is blocked.");t.x=a.x;t.y=a.y;break;}
      check(!active||s.initiative.order[s.initiative.index]===t.id,"It is not this token's turn.",409);
      if(!active){t.spent=0;t.diagonals=0;}
      const result=route(s,t,a.x,a.y,{player:!dm,budget:active?t.speed-t.spent:Infinity});
      check(result,"No legal route within the movement allowance.",409);
      t.x=a.x;t.y=a.y;t.spent=active?t.spent+result.cost:0;t.diagonals=active?result.diagonals:0;break;
    }
    default: throw new RuleError("Unknown board action.");
  }
  return s;
}
function project(s,{dm,userId,table=false}) {
  if(dm&&!table) return s;
  const fog=new Set(s.fog);
  const objects=s.objects.filter(o=>!fog.has(key(o.x,o.y))||(!table&&isToken(o)&&o.ownerId===userId));
  const visible=new Set(objects.map(o=>o.id));
  // Avoid exposing hidden assets, initiative order or hidden token details.
  const order=s.initiative.order.filter(id=>visible.has(id));
  const activeId=s.initiative.order[s.initiative.index];
  return {...s,objects:objects.map(o=>isToken(o)?{
    id:o.id,asset:o.asset,x:o.x,y:o.y,name:o.name,initiative:o.initiative,
    ownerId:!table&&o.ownerId===userId?userId:null,
    speed:!table&&o.ownerId===userId?o.speed:null,spent:!table&&o.ownerId===userId?o.spent:null
  }:o),initiative:{order,index:order.indexOf(activeId),round:s.initiative.round}};
}
module.exports={ASSETS,RuleError,check,name,newBoard,apply,project,route,neighbors};
