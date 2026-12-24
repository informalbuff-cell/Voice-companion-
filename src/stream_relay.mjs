// Experimental D1-compatible stream handler. Caller MUST enforce existing invite
// cookie, same origin, agent bearer/heartbeat and worker identity before dispatch.
// No plaintext audio, no key in browser bundle, no external network.
const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const valid=(s,min,max)=>typeof s==='string'&&s.length>=min&&s.length<=max&&s.length%4===0&&/^[A-Za-z0-9+/]+={0,2}$/.test(s);
const result=(status,data)=>new Response(JSON.stringify(data),{status,headers:{'Content-Type':'application/json','Cache-Control':'no-store','X-Content-Type-Options':'nosniff','X-Robots-Tag':'noindex, nofollow, noarchive','Referrer-Policy':'no-referrer'}});
const err=(s,error)=>result(s,{error});
async function row(db,s,...v){return await db.prepare(s).bind(...v).first()}
async function run(db,s,...v){return await db.prepare(s).bind(...v).run()}
async function all(db,s,...v){return (await db.prepare(s).bind(...v).all()).results}
const idOK=x=>typeof x==='string'&&UUID.test(x);
const seqOK=x=>Number.isSafeInteger(x)&&x>=0&&x<=64;
export async function streamRequest(db,op,d,ctx){
 // ctx is constructed solely by trusted dispatch, never from request body.
 const {owner,worker,agent,scopeOwner}=ctx;
 if(!idOK(worker)||(!agent&&(typeof owner!=='string'||owner.length<1||owner.length>256)))return err(401,'Private authorization required');
 const now=Date.now();
 try{
 if(op==='start'||op==='claim')await run(db,'DELETE FROM stream_turns WHERE expires_at<=?',now);
 if(op==='start'&&!agent){
  if(!idOK(d.id)||!valid(d.wrapped_key,340,720))return err(400,'Invalid stream request');
  if(d.first_frame!==undefined){
   const f=d.first_frame;
   if(d.worker_id!==worker||!f||f.id!==d.id||f.seq!==0||typeof f.final!=='boolean'||!valid(f.iv,16,16)||!valid(f.ciphertext,24,60000))return err(400,'Invalid first encrypted frame or stale worker');
   await db.batch([
    db.prepare("INSERT INTO stream_turns(id,owner_id,worker_id,expires_at,created_at,wrapped_key) SELECT ?,?,?,?,?,? WHERE (SELECT COUNT(*) FROM stream_turns WHERE expires_at>?)<3 OR EXISTS(SELECT 1 FROM stream_turns WHERE id=? OR owner_id=?)").bind(d.id,owner,worker,now+90000,now,d.wrapped_key,now,d.id,owner),
    db.prepare("INSERT INTO stream_frames(turn_id,direction,seq,final,iv,ciphertext) SELECT id,'in',0,?,?,? FROM stream_turns WHERE id=? AND owner_id=? AND worker_id=? AND wrapped_key=? AND created_at=? AND expires_at>? AND next_in=0").bind(Number(f.final),f.iv,f.ciphertext,d.id,owner,worker,d.wrapped_key,now,now)
   ]);
   const opened=await row(db,"SELECT id,next_in,expires_at FROM stream_turns WHERE id=? AND owner_id=? AND worker_id=? AND wrapped_key=? AND created_at=?",d.id,owner,worker,d.wrapped_key,now);
   return opened&&opened.next_in===1?result(201,{id:opened.id,expires_at:opened.expires_at,next:1}):err(429,'One stream per invitation; three total');
  }
  const r=await row(db,"INSERT OR IGNORE INTO stream_turns(id,owner_id,worker_id,expires_at,created_at,wrapped_key) SELECT ?,?,?,?,?,? WHERE (SELECT COUNT(*) FROM stream_turns WHERE expires_at>?)<3 RETURNING id",d.id,owner,worker,now+90000,now,d.wrapped_key,now);
  return r?result(201,{id:r.id,expires_at:now+90000}):err(429,'One stream per invitation; three total');
 }
 if(op==='claim'&&agent){
  const r=await row(db,"UPDATE stream_turns SET status='running' WHERE id=(SELECT id FROM stream_turns WHERE worker_id=? AND status='pending' AND expires_at>? ORDER BY created_at LIMIT 1) AND status='pending' AND NOT EXISTS(SELECT 1 FROM stream_turns WHERE worker_id=? AND status='running' AND expires_at>?) RETURNING id,owner_id,wrapped_key,expires_at",worker,now,worker,now);
  if(!r)return result(200,{turn:null});
  const owner_scope=await scopeOwner(r.owner_id);delete r.owner_id;return result(200,{turn:{...r,owner_scope}});
 }
 if(!idOK(d.id))return err(400,'Invalid turn');
 // Ownership bound to signed cookie / exact verified relay worker.
 const who=agent?'worker_id':'owner_id',identity=agent?worker:owner;
 const t=await row(db,`SELECT * FROM stream_turns WHERE id=? AND ${who}=? AND worker_id=? AND expires_at>?`,d.id,identity,worker,now);
 if(!t)return err(404,'Expired, cancelled or unauthorized turn');
 if(op==='cancel'&&!agent){
  await run(db,'DELETE FROM stream_turns WHERE id=? AND owner_id=? AND worker_id=?',d.id,owner,worker);
  return result(200,{ok:true});
 }
 if((op==='input'&&!agent)||(op==='output'&&agent)){
  const dir=agent?'out':'in';
  if(!seqOK(d.seq)||typeof d.final!=='boolean'||!valid(d.iv,16,16)||!valid(d.ciphertext,24,agent?1500000:60000))return err(400,'Invalid frame');
  if(agent&&t.status!=='running')return err(409,'Not claimed');
  // INSERT SELECT repeats ownership & expiry atomically; trigger enforces exact seq,
  // budget, closure and queue bound. Retry a lost response via the counter.
  const counter=dir==='in'?'next_in':'next_out';
  if(d.seq<t[counter])return result(200,{next:t[counter],already_accepted:true});
  if(d.seq!==t[counter])return err(409,'Sequence mismatch');
  if(t[counter]-t[dir==='in'?'consumed_in':'consumed_out']>9)return err(429,'Backpressure');
  const r=await row(db,`INSERT INTO stream_frames(turn_id,direction,seq,final,iv,ciphertext) SELECT id,?,?,?,?,? FROM stream_turns WHERE id=? AND ${who}=? AND worker_id=? AND expires_at>? RETURNING seq`,dir,d.seq,Number(d.final),d.iv,d.ciphertext,d.id,identity,worker,Date.now());
  return r?result(201,{next:r.seq+1}):err(404,'Expired turn');
 }
 if((op==='events'&&!agent)||(op==='frames'&&agent)){
  const dir=agent?'in':'out',ack=d.after;
  if(!(Number.isSafeInteger(ack)&&ack>=-1&&ack<=64))return err(400,'Invalid cursor');
  let consumed=dir==='in'?'consumed_in':'consumed_out',next=dir==='in'?'next_in':'next_out';
  if(ack>=t[next]||ack<t[consumed])return err(409,'Cursor mismatch');
  // Both operations in one atomic D1 batch. A lost ACK request can be retried.
  if(ack>t[consumed]){
   await db.batch([
    db.prepare(`UPDATE stream_turns SET ${consumed}=? WHERE id=? AND ${who}=? AND worker_id=? AND expires_at>? AND ${consumed}<? AND ${next}>?`).bind(ack,d.id,identity,worker,Date.now(),ack,ack),
    db.prepare(`DELETE FROM stream_frames WHERE turn_id=? AND direction=? AND seq<=? AND EXISTS(SELECT 1 FROM stream_turns WHERE id=? AND ${who}=? AND worker_id=? AND ${consumed}>=?)`).bind(d.id,dir,ack,d.id,identity,worker,ack)
   ]);
  }
  const frames=await all(db,`SELECT seq,final,iv,ciphertext FROM stream_frames WHERE turn_id=? AND direction=? AND seq>? AND EXISTS(SELECT 1 FROM stream_turns WHERE id=? AND ${who}=? AND worker_id=? AND expires_at>?) ORDER BY seq LIMIT 4`,d.id,dir,ack,d.id,identity,worker,Date.now());
  return result(200,{frames,closed:!!t[dir==='in'?'input_closed':'output_closed']});
 }
 return err(404,'Unknown stream operation')
 }catch(e){if(String(e?.message).includes('stream sequence')||String(e?.message).includes('UNIQUE constraint'))return err(409,'Sequence or quota conflict');return err(503,'Stream relay unavailable')}
}
