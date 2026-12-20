"use strict";
const $=id=>document.getElementById(id);
const assets={
  grass:["Grass","Terrain"],road:["Path","Terrain"],stone:["Stone","Terrain"],rubble:["Rubble","Terrain"],brush:["Thicket","Terrain"],water:["Water","Terrain"],
  tree:["Tree","Obstacles"],rock:["Boulder","Obstacles"],wall:["Wall","Obstacles"],door:["Door","Obstacles"],openDoor:["Open door","Obstacles"],chest:["Chest","Obstacles"],barrel:["Barrel","Obstacles"],
  player:["Player","Tokens"],npc:["NPC","Tokens"],enemy:["Enemy","Tokens"]
};
const token=o=>o&&assets[o.asset]?.[1]==="Tokens";
const query=new URLSearchParams(location.search);
let tableMode=query.get("view")==="table",campaign=null,map=null,tool="select",selected=null,zoom=1,busy=false,polling=false,version=0,noticeTimer=null;
let drag=null,hover=null,geometry=null;
const canvas=$("board"),ctx=canvas.getContext("2d"),viewport=$("viewport");
const show=(id,v)=>$(id).hidden=!v;
const p=(tag,txt,cls)=>{const el=document.createElement(tag);if(txt!==undefined)el.textContent=txt;if(cls)el.className=cls;return el;};
function say(message,error=false){
  const s=$("status");s.textContent=message;s.className=error?"error":"";s.hidden=false;
  clearTimeout(noticeTimer);noticeTimer=setTimeout(()=>s.hidden=true,5500);
}
async function api(path,{method="GET",body}={}){
  const res=await fetch("/dnd/api"+path,{method,headers:{"X-DND-Request":"1",...(body!==undefined?{"Content-Type":"application/json"}:{})},...(body!==undefined?{body:JSON.stringify(body)}:{})});
  let data;try{data=await res.json();}catch{throw new Error("Server did not return tabletop data.");}
  if(!res.ok){const e=new Error(data.error||"Request failed.");e.status=res.status;throw e;}
  return data;
}
const base=()=>"/campaigns/"+campaign.id;
const mapPath=()=>base()+"/maps/"+map.id;
const fromForm=form=>Object.fromEntries(new FormData(form));
function gridForm(form){const f=fromForm(form);return {...f,width:Number(f.width),height:Number(f.height),feet:Number(f.feet),sample:form.elements.sample?.checked===true};}
function view(id){version++;for(const s of ["lobby","campaign","editor"])show(s,s===id);document.body.classList.toggle("table-mode",tableMode&&id==="editor");}
function listButton(title,detail,onClick){
  const b=p("button",undefined,"list-card");b.append(p("strong",title),p("small",detail));b.addEventListener("click",()=>run(onClick));return b;
}
function run(fn){Promise.resolve().then(fn).catch(e=>say(e.message,true));}
function setUrl(c,m){const next=new URL(location.href);next.search="";if(c)next.searchParams.set("campaign",c);if(m)next.searchParams.set("map",m);if(tableMode)next.searchParams.set("view","table");history.replaceState(null,"",next);}
async function lobby(){
  tableMode=false;campaign=null;map=null;view("lobby");setUrl();$("breadcrumb").textContent="Campaigns";
  const list=$("campaign-list");list.replaceChildren(p("p","Loading campaigns…"));
  const rows=await api("/campaigns");
  list.replaceChildren(...rows.map(c=>listButton(c.name,c.dm?"Dungeon Master":"Player",()=>openCampaign(c.id))));
  if(!rows.length)list.append(p("p","No campaigns yet."));
}
async function openCampaign(id){
  campaign=await api("/campaigns/"+id);map=null;view("campaign");setUrl(id);
  $("breadcrumb").textContent=campaign.name;$("campaign-title").textContent=campaign.name;
  $("campaign-role").textContent=campaign.dm?"Dungeon Master":"Player";
  show("invite-panel",campaign.dm);show("create-map",campaign.dm);
  if(campaign.dm)$("invite-code").textContent=campaign.inviteCode;
  renderMaps();
}
function renderMaps(){
  const list=$("map-list");list.replaceChildren(...campaign.maps.map(m=>listButton(m.name,m.phase==="game"?"Game phase":"Design phase",()=>openMap(m.id))));
  if(!campaign.maps.length)list.append(p("p",campaign.dm?"Create your first map above.":"No maps have been released for play yet."));
}
async function openMap(id){
  const response=await api(base()+"/maps/"+id+(tableMode?"?view=table":""));
  map=response;selected=null;tool="select";zoom=1;view("editor");setUrl(campaign.id,id);
  $("breadcrumb").textContent=campaign.name+" / "+map.name;render(true);
  viewport.scrollLeft=0;viewport.scrollTop=0;
}
async function refresh(){
  if(!map||busy||polling||document.hidden||drag)return;
  const v=version,path=mapPath(),old=map.revision;
  polling=true;
  try{
    const next=await api(path+(tableMode?"?view=table":""));
    if(v!==version||busy||!map||map.revision!==old||drag)return;
    if(next.revision!==old){map=next;render();}
    $("sync-label").textContent="Synced";
  }catch(e){
    if(v!==version)return;
    $("sync-label").textContent="Disconnected";
    if(e.status===404||e.status===409){say(e.message,true);tableMode=false;await openCampaign(campaign.id);}
  }finally{polling=false;}
}
async function action(action){
  if(!map||busy||tableMode)return;
  busy=true;const v=version,path=mapPath();$("sync-label").textContent="Saving…";
  try{
    const next=await api(path+"/actions",{method:"POST",body:{revision:map.revision,action}});
    if(v===version){map=next;render(true);$("sync-label").textContent="Synced";}
  }catch(e){say(e.message,true);if(v===version)$("sync-label").textContent="Refresh needed";}
  finally{busy=false;if(v===version)await refresh();}
}
function formSubmit(id,fn){$(id).addEventListener("submit",e=>{e.preventDefault();run(()=>fn(e.currentTarget||$(id)));});}
formSubmit("create-campaign",async f=>{const c=await api("/campaigns",{method:"POST",body:fromForm(f)});f.reset();await openCampaign(c.id);});
formSubmit("join-campaign",async f=>{const c=await api("/join",{method:"POST",body:{code:f.elements.code.value.trim()}});f.reset();await openCampaign(c.id);});
formSubmit("create-map",async f=>{const m=await api(base()+"/maps",{method:"POST",body:gridForm(f)});await openMap(m.id);});
formSubmit("map-settings",f=>action({type:"settings",...gridForm(f)}));
formSubmit("token-form",f=>{const v=fromForm(f);return action({type:"token",id:selected,...v,ownerId:v.ownerId?Number(v.ownerId):null,speed:Number(v.speed),initiative:Number(v.initiative)});});
$("back-campaigns").onclick=()=>run(lobby);
$("back-maps").onclick=()=>run(()=>openCampaign(campaign.id));
$("refresh-maps").onclick=()=>run(()=>openCampaign(campaign.id));
$("copy-invite").onclick=()=>run(async()=>{await navigator.clipboard.writeText(campaign.inviteCode);say("Invitation code copied.");});
$("reset-invite").onclick=()=>run(async()=>{if(!confirm("Reset the code? Existing members keep access."))return;const r=await api(base()+"/invite",{method:"POST",body:{}});campaign.inviteCode=r.inviteCode;$("invite-code").textContent=r.inviteCode;say("Invitation code reset.");});
$("shared-view").onclick=()=>{const url=new URL(location.href);url.searchParams.set("view","table");window.open(url,"_blank","noopener");};
$("hide-all").onclick=()=>{if(confirm("Hide every cell from players?"))run(()=>action({type:"fogAll",hidden:true}));};
$("reveal-all").onclick=()=>run(()=>action({type:"fogAll",hidden:false}));
$("delete-asset").onclick=()=>run(()=>action({type:"delete",id:selected}));
$("toggle-door").onclick=()=>run(()=>action({type:"door",id:selected}));
$("start-initiative").onclick=()=>run(()=>action({type:"start"}));
$("next-turn").onclick=()=>run(()=>action({type:"next"}));
$("end-initiative").onclick=()=>run(()=>action({type:"end"}));
for(const b of document.querySelectorAll("[data-phase]"))b.onclick=()=>run(()=>action({type:"phase",phase:b.dataset.phase}));
for(const b of document.querySelectorAll("[data-tool]"))b.onclick=()=>setTool(b.dataset.tool);
const changeZoom=v=>{zoom=Math.max(.45,Math.min(2,v));$("zoom-reset").textContent=Math.round(zoom*100)+"%";draw();};
$("zoom-in").onclick=()=>changeZoom(zoom+.15);$("zoom-out").onclick=()=>changeZoom(zoom-.15);$("zoom-reset").onclick=()=>changeZoom(1);
function setTool(v){tool=v;selected=null;render(true);}
function render(force=false){
  if(!map)return;
  const s=map.board,design=map.dm&&s.phase==="design",game=s.phase==="game";
  if(!design&&(assets[tool]||tool==="erase"))tool="select";
  if(!map.dm&&["hide","reveal"].includes(tool))tool="select";
  $("map-name").textContent=map.name;$("map-meta").textContent=(map.dm?"Dungeon Master":tableMode?"Shared display":"Player")+" · "+(game?"Game phase":"Design phase");
  show("phase-switch",map.dm);show("shared-view",map.dm&&game);show("asset-tools",design);show("settings-panel",design);show("fog-tools",map.dm);show("player-help",!map.dm&&!tableMode);
  for(const b of document.querySelectorAll("[data-phase]")){b.classList.toggle("active",b.dataset.phase===s.phase);b.disabled=b.dataset.phase===s.phase;}
  for(const b of document.querySelectorAll("[data-tool]"))b.classList.toggle("active",b.dataset.tool===tool);
  $("tool-label").textContent=assets[tool]?"Place "+assets[tool][0]:({select:"Select / move",pan:"Pan board",hide:"Hide cells",reveal:"Reveal cells",erase:"Erase asset"})[tool];
  const f=$("map-settings");if(force||!f.contains(document.activeElement))for(const k of ["grid","width","height","feet","diagonal"])f.elements[k].value=s[k];
  $("grid-label").textContent=s.width+" × "+s.height+" · "+s.feet+" ft / "+(s.grid==="hex"?"hex":"square");
  canvas.classList.toggle("pan",tool==="pan"||tableMode);
  renderSelection(force);renderInitiative();draw();
}
function renderSelection(force){
  const s=map.board,design=map.dm&&s.phase==="design",o=s.objects.find(o=>o.id===selected);
  if(!o)selected=null;
  show("selection-empty",!o);show("selection-info",!!o);if(!o)return;
  $("selected-title").textContent=o.name||assets[o.asset][0];
  $("selected-position").textContent="Column "+(o.x+1)+" · Row "+(o.y+1);
  show("delete-asset",design);show("toggle-door",map.dm&&["door","openDoor"].includes(o.asset));
  show("token-form",design&&token(o));show("override-label",map.dm&&s.phase==="game"&&token(o));
  const f=$("token-form");if(design&&token(o)&&(force||!f.contains(document.activeElement))){
    for(const k of ["name","speed","initiative"])f.elements[k].value=o[k];
    const sel=f.elements.ownerId;sel.replaceChildren(new Option("DM only",""),...campaign.members.map(m=>new Option(m.name,String(m.id))));sel.value=o.ownerId==null?"":String(o.ownerId);
  }
  $("movement-info").textContent=token(o)&&o.speed!=null?(s.initiative.round?"Remaining movement: "+Math.max(0,o.speed-o.spent)+" / "+o.speed+" ft":"Speed: "+o.speed+" ft"):"";
}
function renderInitiative(){
  const s=map.board,i=s.initiative,active=i.order[i.index],items=i.order.map(id=>s.objects.find(o=>o.id===id)).filter(Boolean);
  $("round-label").textContent=i.round?"Round "+i.round:"";
  $("initiative-list").replaceChildren(...items.map(o=>{const li=p("li",undefined,"initiative-item"+(o.id===active?" current":""));li.append(p("span",o.id===active?"▶":"·"),p("span",o.name),p("span",String(o.initiative)));return li;}));
  show("initiative-empty",!i.round);show("start-initiative",map.dm&&s.phase==="game"&&!i.round);show("end-initiative",map.dm&&!!i.round);
  show("next-turn",!!i.round&&(map.dm||s.objects.some(o=>o.id===active&&o.ownerId===map.userId)));
}
// Original tactical symbols, drawn in canvas rather than third-party artwork.
const terrainFill={grass:"#758e67",road:"#c0ad83",stone:"#999f97",rubble:"#96937e",brush:"#718154",water:"#587f99"};
const teamColor={player:"#397ba9",npc:"#c18c42",enemy:"#b2534c"};
function circle(c,x,y,r,fill,stroke,width=1){c.beginPath();c.arc(x,y,r,0,Math.PI*2);c.fillStyle=fill;c.fill();if(stroke){c.strokeStyle=stroke;c.lineWidth=width;c.stroke();}}
function line(c,pts,color,width=1){c.beginPath();pts.forEach(([x,y],i)=>i?c.lineTo(x,y):c.moveTo(x,y));c.strokeStyle=color;c.lineWidth=width;c.stroke();}
function polygon(c,pts,fill,stroke,width=1){c.beginPath();pts.forEach(([x,y],i)=>i?c.lineTo(x,y):c.moveTo(x,y));c.closePath();if(fill){c.fillStyle=fill;c.fill();}if(stroke){c.lineWidth=width;c.strokeStyle=stroke;c.stroke();}}
function symbol(c,a,x,y,size,label){
  c.save();c.translate(x,y);c.scale(size/40,size/40);
  if(terrainFill[a]){
    c.fillStyle=terrainFill[a];c.fillRect(-16,-16,32,32);
    if(a==="grass"||a==="brush"){for(const [x,y] of [[-9,-5],[5,-9],[-3,10],[10,8]])line(c,[[x-3,y+3],[x,y-3],[x+3,y+3]],"#4b6344",1.4);}
    if(a==="road")line(c,[[-12,0],[12,0]],"#d9c5a0",2);
    if(a==="stone")for(const y of [-10,0,10])line(c,[[-16,y],[16,y]],"#69736d",1);
    if(a==="rubble")for(const [x,y] of [[-9,-6],[6,-8],[0,7],[12,9]])polygon(c,[[x-4,y+3],[x-2,y-4],[x+5,y-2],[x+4,y+4]],"#bdb7a4","#696658",1);
    if(a==="water")for(const y of [-9,0,9])line(c,[[-12,y],[ -6,y-2],[0,y],[6,y-2],[12,y]],"#b6cdd1",1.4);
  }else if(a==="tree"){
    circle(c,2,3,14,"#28462d","#1e3522",1.5);circle(c,-5,-4,9,"#52774a");circle(c,6,-4,8,"#618553");circle(c,0,5,9,"#426a3f");circle(c,0,0,3,"#9e8a57");
  }else if(a==="rock"){polygon(c,[[-14,3],[-10,-10],[3,-15],[14,-7],[15,6],[5,14],[-9,11]],"#8b938d","#3c4a43",2);line(c,[[-10,-10],[0,-4],[14,-7]],"#c1c5b8",2);}
  else if(a==="wall"){c.fillStyle="#4b5551";c.fillRect(-17,-15,34,30);c.strokeStyle="#293431";c.lineWidth=2;c.strokeRect(-17,-15,34,30);for(const y of [-5,5])line(c,[[-17,y],[17,y]],"#a4aca1",1);line(c,[[0,-15],[0,-5]],"#a4aca1");line(c,[[-7,-5],[-7,5]],"#a4aca1");line(c,[[8,-5],[8,5]],"#a4aca1");line(c,[[0,5],[0,15]],"#a4aca1");}
  else if(a==="door"||a==="openDoor"){line(c,[[-14,-15],[-14,15],[14,15]],"#66513b",4);if(a==="door"){c.fillStyle="#936d43";c.fillRect(-11,-13,22,26);line(c,[[0,-13],[0,13]],"#63462c",1);circle(c,7,1,2,"#dfbd73");}else line(c,[[-12,13],[9,-9]],"#c59c64",3);}
  else if(a==="chest"){c.fillStyle="#8f6945";c.fillRect(-14,-10,28,20);c.strokeStyle="#493926";c.lineWidth=2;c.strokeRect(-14,-10,28,20);line(c,[[-14,-1],[14,-1]],"#e0b46e",2);circle(c,0,2,2,"#e6d09a");}
  else if(a==="barrel"){circle(c,0,0,13,"#99754b","#503824",2);circle(c,0,0,9,"#b48d5e","#735537",1);line(c,[[-8,-3],[8,-3]],"#735537");line(c,[[-8,4],[8,4]],"#735537");}
  else if(teamColor[a]){
    circle(c,0,1,15,teamColor[a],"#e9eadf",2.3);circle(c,0,-4,4,"#e9eadf");polygon(c,[[-7,9],[-5,2],[5,2],[7,9]],"#e9eadf");if(a==="enemy")line(c,[[-8,-7],[-11,-12]],"#e9eadf",2);
  }
  c.restore();
  if(label){c.save();c.font="600 "+Math.max(10,size*.24)+"px system-ui";c.textAlign="center";const text=label.length>12?label.slice(0,11)+"…":label;const w=c.measureText(text).width+8;c.fillStyle="#18221be8";c.fillRect(x-w/2,y+size*.35,w,Math.max(13,size*.29));c.fillStyle="#fff";c.fillText(text,x,y+size*.58);c.restore();}
}
for(const group of ["Terrain","Obstacles","Tokens"]){
  const section=p("div",undefined,"asset-category"),grid=p("div",undefined,"asset-grid");section.append(p("h3",group),grid);
  for(const [a,[label,category]] of Object.entries(assets)){
    if(category!==group)continue;
    const b=p("button",undefined,"asset-button");b.dataset.tool=a;b.draggable=true;b.title=label;
    const icon=document.createElement("canvas");icon.width=64;icon.height=64;symbol(icon.getContext("2d"),a,32,32,60);
    b.append(icon,p("span",label));b.onclick=()=>setTool(a);
    b.ondragstart=e=>{if(!map?.dm||map.board.phase!=="design"){e.preventDefault();return;}setTool(a);e.dataTransfer.setData("text/plain",a);e.dataTransfer.effectAllowed="copy";};
    grid.append(b);
  }$("palette").append(section);
}
function geo(s){
  const size=42*zoom;
  if(s.grid==="square")return {size,w:s.width*size,h:s.height*size,center:(x,y)=>[(x+.5)*size,(y+.5)*size],points:(x,y)=>[[x*size,y*size],[(x+1)*size,y*size],[(x+1)*size,(y+1)*size],[x*size,(y+1)*size]]};
  const r=size/Math.sqrt(3),step=r*1.5,center=(x,y)=>[(x+.5+(y%2)*.5)*size,r+y*step];
  return {size,w:(s.width+.5)*size,h:2*r+(s.height-1)*step,center,points:(x,y)=>{const [cx,cy]=center(x,y);return Array.from({length:6},(_,i)=>[cx+r*Math.cos((60*i-90)*Math.PI/180),cy+r*Math.sin((60*i-90)*Math.PI/180)]);}};
}
function draw(){
  if(!map)return;
  const s=map.board,g=geo(s);geometry=g;
  const dpr=Math.min(window.devicePixelRatio||1,1.5),w=Math.ceil(g.w),h=Math.ceil(g.h);
  if(canvas.width!==Math.ceil(w*dpr)||canvas.height!==Math.ceil(h*dpr)){
    canvas.width=Math.ceil(w*dpr);canvas.height=Math.ceil(h*dpr);canvas.style.width=w+"px";canvas.style.height=h+"px";
  }
  ctx.setTransform(dpr,0,0,dpr,0,0);ctx.clearRect(0,0,w,h);ctx.fillStyle="#18251c";ctx.fillRect(0,0,w,h);
  const fog=new Set(s.fog),byCell=new Map();
  for(const o of s.objects){const k=o.x+","+o.y;if(!byCell.has(k))byCell.set(k,[]);byCell.get(k).push(o);}
  for(let y=0;y<s.height;y++)for(let x=0;x<s.width;x++){
    const k=x+","+y,items=byCell.get(k)||[],terrain=items.find(o=>terrainFill[o.asset]),hidden=fog.has(k),pts=g.points(x,y),[cx,cy]=g.center(x,y);
    polygon(ctx,pts,hidden&&!map.dm?"#26312d":terrainFill[terrain?.asset]||((x+y)%2?"#899a78":"#8fa17d"),"#52684f",.8);
    if(!hidden||map.dm){
      if(terrain&&["rubble","water","brush","stone"].includes(terrain.asset))symbol(ctx,terrain.asset,cx,cy,g.size*.78);
      for(const o of items.filter(o=>!terrainFill[o.asset])){symbol(ctx,o.asset,cx,cy,g.size*.9,token(o)?o.name:null);}
    }else if(!tableMode){for(const o of items.filter(o=>token(o)&&o.ownerId===map.userId))symbol(ctx,o.asset,cx,cy,g.size*.85,o.name);}
    if(hidden&&map.dm){polygon(ctx,pts,"#202c27a8","#5c7270",1);line(ctx,[[cx-g.size*.16,cy-g.size*.16],[cx+g.size*.16,cy+g.size*.16]],"#dae0d399",1.5);}
    if(items.some(o=>o.id===selected))polygon(ctx,pts,null,"#ffe7a0",Math.max(2,zoom*2.5));
    if(hover?.x===x&&hover?.y===y)polygon(ctx,pts,null,"#f5e9bb",2);
  }
  if(drag?.item&&hover&&tool==="select"){
    const [cx,cy]=g.center(hover.x,hover.y);ctx.globalAlpha=.65;symbol(ctx,drag.item.asset,cx,cy,g.size*.9);ctx.globalAlpha=1;
  }
}
function cell(e){
  if(!map||!geometry)return null;
  const r=canvas.getBoundingClientRect(),g=geometry,s=map.board;
  const x=(e.clientX-r.left)*g.w/r.width,y=(e.clientY-r.top)*g.h/r.height;
  if(s.grid==="square"){
    const col=Math.floor(x/g.size),row=Math.floor(y/g.size);
    return col>=0&&row>=0&&col<s.width&&row<s.height?{x:col,y:row}:null;
  }
  // Nearest center is equivalent to point containment in this regular hex tiling; test edge hexes explicitly.
  let best=null,d=Infinity;
  for(let yy=0;yy<s.height;yy++)for(let xx=0;xx<s.width;xx++){
    const [cx,cy]=g.center(xx,yy),dist=(cx-x)**2+(cy-y)**2;
    if(dist<d){d=dist;best={x:xx,y:yy};}
  }
  const pts=g.points(best.x,best.y);let sign=0;
  for(let i=0;i<6;i++){const [a,b]=pts[i],[c,d]=pts[(i+1)%6],cross=(c-a)*(y-b)-(d-b)*(x-a);if(Math.abs(cross)<.001)continue;const next=Math.sign(cross);if(sign&&sign!==next)return null;sign=next;}
  return best;
}
function itemAt(v){if(!v)return null;const items=map.board.objects.filter(o=>o.x===v.x&&o.y===v.y);return items.find(token)||items.find(o=>assets[o.asset][1]==="Obstacles")||items[0]||null;}
function same(a,b){return a&&b&&a.x===b.x&&a.y===b.y;}
function movable(o){return !!o&&(map.dm&&map.board.phase==="design"||token(o)&&map.board.phase==="game"&&(map.dm||o.ownerId===map.userId));}
function move(o,v){if(!movable(o))return say("You cannot move this asset.",true);run(()=>action({type:map.board.phase==="design"?"moveAsset":"move",id:o.id,...v,override:$("override").checked}));}
function activate(v){
  if(!v||tableMode)return;
  const o=itemAt(v);
  if(assets[tool])return run(()=>action({type:"place",asset:tool,...v}));
  if(tool==="hide"||tool==="reveal")return run(()=>action({type:"fog",hidden:tool==="hide",...v}));
  if(tool==="erase"){if(o)run(()=>action({type:"delete",id:o.id}));return;}
  if(tool!=="select")return;
  const active=map.board.objects.find(o=>o.id===selected);
  if(active&&movable(active)&&(!o||terrainFill[o.asset])&&!same(active,v)){move(active,v);return;}
  selected=o?.id||null;$("override").checked=false;renderSelection(true);renderInitiative();draw();
}
canvas.addEventListener("pointerdown",e=>{
  if(!map||busy||e.button!==0)return;
  e.preventDefault();canvas.focus({preventScroll:true});const v=cell(e);
  const pan=tool==="pan"||tableMode;
  drag={pointer:e.pointerId,startX:e.clientX,startY:e.clientY,scrollX:viewport.scrollLeft,scrollY:viewport.scrollTop,from:v,item:!pan&&tool==="select"?itemAt(v):null,pan,moved:false};
  canvas.setPointerCapture(e.pointerId);
});
canvas.addEventListener("pointermove",e=>{
  if(!map)return;
  if(drag&&drag.pointer===e.pointerId){
    drag.moved||=Math.hypot(e.clientX-drag.startX,e.clientY-drag.startY)>6;
    if(drag.pan){viewport.scrollLeft=drag.scrollX+drag.startX-e.clientX;viewport.scrollTop=drag.scrollY+drag.startY-e.clientY;return;}
  }
  const v=cell(e);if(same(v,hover)||!v&&!hover)return;hover=v;$("cell-label").textContent=v?"Column "+(v.x+1)+" / Row "+(v.y+1):"Select a cell";draw();
});
canvas.addEventListener("pointerup",e=>{
  if(!drag||drag.pointer!==e.pointerId)return;
  const d=drag,v=cell(e);drag=null;hover=v;
  if(d.pan){draw();return;}
  if(d.moved&&tool==="select"&&movable(d.item)&&v&&!same(d.from,v)){if(selected!==d.item.id)$("override").checked=false;selected=d.item.id;move(d.item,v);}
  else if(!d.moved)activate(v);
  draw();
});
canvas.addEventListener("pointercancel",()=>{drag=null;hover=null;draw();});
canvas.addEventListener("pointerleave",()=>{if(!drag){hover=null;draw();}});
canvas.addEventListener("dragover",e=>{if(map?.dm&&map.board.phase==="design"){e.preventDefault();e.dataTransfer.dropEffect="copy";const v=cell(e);if(!same(v,hover)){hover=v;draw();}}});
canvas.addEventListener("drop",e=>{e.preventDefault();const a=e.dataTransfer.getData("text/plain"),v=cell(e);if(assets[a]&&v&&map?.dm&&map.board.phase==="design")run(()=>action({type:"place",asset:a,...v}));});
canvas.addEventListener("keydown",e=>{
  if(!map||tableMode)return;
  const s=map.board;
  if(e.key==="Escape"){selected=null;render(true);return;}
  if(e.key==="Delete"&&selected&&map.dm&&s.phase==="design"){e.preventDefault();run(()=>action({type:"delete",id:selected}));return;}
  const dirs={ArrowLeft:[-1,0],ArrowRight:[1,0],ArrowUp:[0,-1],ArrowDown:[0,1]};
  if(dirs[e.key]){e.preventDefault();const [dx,dy]=dirs[e.key],v=hover||{x:0,y:0};hover={x:Math.max(0,Math.min(s.width-1,v.x+dx)),y:Math.max(0,Math.min(s.height-1,v.y+dy))};$("cell-label").textContent="Column "+(hover.x+1)+" / Row "+(hover.y+1);draw();}
  else if(e.key==="Enter"&&hover){e.preventDefault();activate(hover);}
});
setInterval(()=>run(refresh),1500);
run(async()=>{
  const c=query.get("campaign"),m=query.get("map");
  if(c){campaign=await api("/campaigns/"+c);if(m){await openMap(m);return;}tableMode=false;await openCampaign(c);}
  else await lobby();
});
