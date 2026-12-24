/* Voice Companion browser-local Shruti adapter.
 * Derived from documented Cactus/Udgam WASM ABI, not a copy of model code.
 * Keep all PCM in this worker; caller must explicitly decide whether to send text.
 */
'use strict';
(function(root){
const MODEL_BYTES=29742633;
const MODEL_SHA='197166720f32163bc2102ebf9dc0374d51ec9928175649071da92d943cca0d9e';
const WASM_SHA='a6f87da3e7a9e83c13982979f115cf0afa4b1a63641e58f31aa87dec8afd13d2';
const WASM_BYTES=929785;
const SR=16000,MAX_TURN=SR*25,MAX_CHUNK=SR*2,OUT_CAP=262144;
async function verify(bytes,size,sha,subtle){
 if(!(bytes instanceof Uint8Array)||bytes.byteLength!==size||!subtle)throw Error('Invalid or unverifiable asset');
 const digest=new Uint8Array(await subtle.digest('SHA-256',bytes));
 const actual=Array.from(digest,x=>x.toString(16).padStart(2,'0')).join('');
 if(actual!==sha)throw Error('Asset checksum mismatch');
 return bytes;
}
class Engine {
 constructor(m){this.m=m;this.loaded=false;this.active=null;this.encoder=new TextEncoder();}
 alloc(n){const p=this.m._malloc(n);if(!p)throw Error('Speech worker memory exhausted');return p;}
 wipe(p,n){if(p){this.m.HEAPU8.fill(0,p,p+n);this.m._free(p);}}
 result(n,p){if(n<0||n>=OUT_CAP)throw Error('Native ASR failure');return JSON.parse(this.m.UTF8ToString(p));}
 async load(bytes,subtle){
  await verify(bytes,MODEL_BYTES,MODEL_SHA,subtle);
  const p=this.alloc(bytes.byteLength);try{this.m.HEAPU8.set(bytes,p);if(this.m._needle_load(p,BigInt(bytes.byteLength))<0||!(this.m._needle_models()&2))throw Error('Cannot load speech model');this.loaded=true;}finally{this.wipe(p,bytes.byteLength);}
 }
 start(id){if(!this.loaded||this.active)throw Error('Invalid stream start');if(!Number.isSafeInteger(id)||id<0)throw Error('Invalid generation');this.active={id,seq:0,samples:0,committed:[],words:[],language:null};}
 feed(id,seq,pcm){
  const s=this.active;if(!s||s.id!==id||s.seq!==seq)throw Error('Invalid generation or sequence');
  if(!(pcm instanceof Float32Array)||pcm.length<1||pcm.length>MAX_CHUNK||s.samples+pcm.length>MAX_TURN)throw Error('Invalid chunk duration');
  for(const x of pcm)if(!Number.isFinite(x)||Math.abs(x)>1)throw Error('Invalid PCM');
  const size=pcm.byteLength,p=this.alloc(size);let out=0;
  try{
   out=this.alloc(OUT_CAP);
   this.m.HEAPU8.set(new Uint8Array(pcm.buffer,pcm.byteOffset,size),p);
   const t=performance.now(),n=this.m._needle_stream_transcribe_process(p,pcm.length,0,0,out,OUT_CAP);
   const evt=this.result(n,out),ms=performance.now()-t;
   s.samples+=pcm.length;s.seq++;
   return {...this.accumulate(evt),ms};
  }finally{this.wipe(p,size);this.wipe(out,OUT_CAP);}
 }
 endpoint(id,pcm){
  if(!this.loaded||this.active||!Number.isSafeInteger(id)||id<0||!(pcm instanceof Float32Array)||!pcm.length||pcm.length>MAX_TURN)throw Error("Invalid endpoint input");
  for(const x of pcm)if(!Number.isFinite(x)||Math.abs(x)>1)throw Error("Invalid PCM");
  const size=pcm.byteLength,p=this.alloc(size);let out=0;
  try{
   out=this.alloc(OUT_CAP);this.m.HEAPU8.set(new Uint8Array(pcm.buffer,pcm.byteOffset,size),p);
   const t=performance.now(),n=this.m._needle_transcribe(p,pcm.length,0,0,1,out,OUT_CAP),evt=this.result(n,out);
   this.active={id,seq:0,samples:pcm.length,committed:[],words:[],language:null};return {...this.accumulate(evt),pending:"",ms:performance.now()-t};
  }finally{this.active=null;this.wipe(p,size);this.wipe(out,OUT_CAP);}
 }
 accumulate(e){
  const s=this.active;
  if(typeof e.text==='string'&&e.text.trim())s.committed.push(e.text.trim());
  if(Array.isArray(e.words))for(const w of e.words)if(typeof w.word==='string'&&Number.isFinite(w.probability)&&w.probability>=0&&w.probability<=1&&Number.isFinite(w.start)&&Number.isFinite(w.end)&&w.start>=0&&w.end>=w.start)s.words.push({word:w.word,start:w.start,end:w.end,probability:w.probability});
  if(typeof e.language==='string')s.language=e.language;
  return {id:s.id,committed:s.committed.join(' '),pending:typeof e.pending==='string'?e.pending:'',language:s.language,received:s.samples/SR,words:[...s.words]};
 }
 end(id,emit=true){
  const s=this.active;if(!s||s.id!==id)throw Error('Invalid stream end');
  let out=0;
  try{out=this.alloc(OUT_CAP);const e=this.result(this.m._needle_stream_transcribe_stop(out,OUT_CAP),out);const r=this.accumulate(e);return emit?{...r,pending:''}:null;}
  finally{this.active=null;this.wipe(out,OUT_CAP);}
 }
 cancel(id){if(this.active?.id===id){if(this.active.samples===0)this.active=null;else this.end(id,false);return true;}return false;}
}
root.LocalShruti={Engine,verify,MODEL_BYTES,MODEL_SHA,WASM_BYTES,WASM_SHA,SR,MAX_TURN,MAX_CHUNK};
if(typeof module!=='undefined')module.exports=root.LocalShruti;
})(globalThis);

