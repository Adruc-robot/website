const express = require("express");
const { randomBytes } = require("node:crypto");
const db = require("../services/db");
const board = require("../dnd/board");
const router = express.Router();
const {check,name,RuleError}=board;
const id=v=>{const n=Number(v);check(Number.isSafeInteger(n)&&n>0&&n<=4294967295,"Invalid ID.");return n;};
const userId=req=>Number(req.session.user.id);
const invite=()=>randomBytes(18).toString("hex");
const state=row=>typeof row.state==="string"?JSON.parse(row.state):row.state;

router.get("/",(req,res)=>{
  if(!req.session.user) return res.redirect("/login");
  res.render("dnd/index",{title:"Tabletop",activePage:"dnd"});
});
router.use("/api",(req,res,next)=>{
  res.set("Cache-Control","no-store");
  if(!req.session.user) return res.status(401).json({error:"Please sign in again."});
  // A cross-origin website cannot set this custom header without CORS approval.
  // No CORS is enabled for the tabletop.
  if(!["GET","HEAD"].includes(req.method)&&req.get("X-DND-Request")!=="1")
    return res.status(403).json({error:"Invalid request."});
  next();
});
router.use("/api",express.json({limit:"64kb"}));
async function campaign(req, connection=db) {
  const uid=userId(req);
  const [rows]=await connection.query(`
    SELECT c.* FROM dnd_campaigns c
    LEFT JOIN dnd_members m ON m.campaign_id=c.id AND m.user_id=?
    WHERE c.id=? AND (c.owner_id=? OR m.user_id IS NOT NULL)
  `,[uid,id(req.params.campaignId),uid]);
  check(rows.length,"Campaign not found.",404);
  return {...rows[0],dm:Number(rows[0].owner_id)===uid};
}
async function members(c,connection=db) {
  const [rows]=await connection.query(`
    SELECT u.id, COALESCE(NULLIF(u.alias,''), CONCAT('Player ',u.id)) AS name
    FROM users u WHERE u.id=? OR u.id IN (
      SELECT user_id FROM dnd_members WHERE campaign_id=?
    ) ORDER BY name,u.id
  `,[c.owner_id,c.id]);
  return rows;
}
function campaignJson(c) {return {id:c.id,name:c.name,dm:c.dm,...(c.dm?{inviteCode:c.invite_code}:{})};}
async function getMap(req,c,connection=db,lock=false) {
  const [rows]=await connection.query(`
    SELECT * FROM dnd_maps WHERE id=? AND campaign_id=? ${lock?"FOR UPDATE":""}
  `,[id(req.params.mapId),c.id]);
  check(rows.length&&(c.dm||rows[0].phase==="game"),"Map not found.",404);
  return rows[0];
}
function mapJson(row,c,req) {
  const table=req.query.view==="table";
  // A DM can open a second browser window at ?view=table for a shared display.
  check(!table||row.phase==="game","Shared display is available during game phase.",409);
  return {id:row.id,name:row.name,revision:row.revision,dm:c.dm&&!table,
    userId:table?null:userId(req),board:board.project(state(row),{dm:c.dm,userId:userId(req),table})};
}
router.get("/api/campaigns",async(req,res)=>{
  const uid=userId(req);
  const [rows]=await db.query(`
    SELECT c.id,c.name,c.owner_id FROM dnd_campaigns c
    LEFT JOIN dnd_members m ON m.campaign_id=c.id AND m.user_id=?
    WHERE c.owner_id=? OR m.user_id IS NOT NULL ORDER BY c.name,c.id
  `,[uid,uid]);
  res.json(rows.map(c=>({id:c.id,name:c.name,dm:Number(c.owner_id)===uid})));
});
router.post("/api/campaigns",async(req,res)=>{
  check(name(req.body?.name),"Enter a campaign name (1–100 characters).");
  const [result]=await db.query("INSERT INTO dnd_campaigns (name,owner_id,invite_code) VALUES (?,?,?)",[req.body.name.trim(),userId(req),invite()]);
  res.status(201).json({id:result.insertId});
});
router.post("/api/join",async(req,res)=>{
  const code=req.body?.code;
  check(typeof code==="string"&&/^[a-f0-9]{36}$/i.test(code),"Enter the 36-character invitation code.");
  const [rows]=await db.query("SELECT id,owner_id FROM dnd_campaigns WHERE invite_code=?",[code.toLowerCase()]);
  check(rows.length,"Invalid invitation code.",404);
  const c=rows[0];
  if(Number(c.owner_id)!==userId(req))
    await db.query("INSERT IGNORE INTO dnd_members (campaign_id,user_id) VALUES (?,?)",[c.id,userId(req)]);
  res.json({id:c.id});
});
router.get("/api/campaigns/:campaignId",async(req,res)=>{
  const c=await campaign(req);
  const [maps]=await db.query("SELECT id,name,phase FROM dnd_maps WHERE campaign_id=? AND (? OR phase='game') ORDER BY name,id",[c.id,c.dm?1:0]);
  res.json({...campaignJson(c),maps,members:c.dm?await members(c):[]});
});
router.post("/api/campaigns/:campaignId/invite",async(req,res)=>{
  const c=await campaign(req);check(c.dm,"Only the DM can reset invitations.",403);
  const code=invite();
  await db.query("UPDATE dnd_campaigns SET invite_code=? WHERE id=?",[code,c.id]);
  res.json({inviteCode:code});
});
router.post("/api/campaigns/:campaignId/maps",async(req,res)=>{
  const c=await campaign(req);check(c.dm,"Only the DM can create maps.",403);
  check(name(req.body?.name),"Enter a map name (1–100 characters).");
  const s=board.newBoard(req.body);
  const [result]=await db.query("INSERT INTO dnd_maps (campaign_id,name,state) VALUES (?,?,?)",[c.id,req.body.name.trim(),JSON.stringify(s)]);
  res.status(201).json({id:result.insertId});
});
router.get("/api/campaigns/:campaignId/maps/:mapId",async(req,res)=>{
  const c=await campaign(req);
  const row=await getMap(req,c);
  res.json(mapJson(row,c,req));
});
router.post("/api/campaigns/:campaignId/maps/:mapId/actions",async(req,res)=>{
  check(req.query.view!=="table","Shared display is read-only.",403);
  const connection=await db.getConnection();
  try {
    await connection.beginTransaction();
    const c=await campaign(req,connection);
    const row=await getMap(req,c,connection,true);
    check(req.body?.revision===row.revision,"The board changed. Try again after it refreshes.",409);
    const s=state(row);
    board.apply(s,req.body.action,{dm:c.dm,userId:userId(req),members:c.dm?(await members(c,connection)).map(m=>Number(m.id)):[]});
    await connection.query("UPDATE dnd_maps SET state=?,phase=?,revision=revision+1 WHERE id=?",
      [JSON.stringify(s),s.phase,row.id]);
    await connection.commit();
    res.json(mapJson({...row,state:s,phase:s.phase,revision:row.revision+1},c,req));
  } catch(err) {await connection.rollback();throw err;} finally {connection.release();}
});
router.use("/api",(req,res)=>res.status(404).json({error:"Not found."}));
router.use("/api",(err,req,res,next)=>{
  if(res.headersSent) return next(err);
  if(err instanceof RuleError||err.status===400||err.status===413)
    return res.status(err.status||400).json({error:err instanceof RuleError?err.message:"Invalid request data."});
  console.error("Tabletop error:",err);
  res.status(500).json({error:"Tabletop request failed. Check the server log."});
});
module.exports=router;
