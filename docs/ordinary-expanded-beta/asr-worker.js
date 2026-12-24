/* Local browser-only ASR. No transcript/PCM network calls. */
'use strict';
importScripts('../asr/needle/needle.js','../asr/engine.js');
const {Engine,verify,MODEL_BYTES,MODEL_SHA,WASM_BYTES,WASM_SHA}=self.LocalShruti;
let engine=null,loading=false;
const MAX_WASM=WASM_BYTES;
function send(x){self.postMessage(x);}
self.onmessage=async({data:m})=>{
 if(!m||typeof m.type!=='string')return;
 let startedInit=false;
 try{
  if(m.type==='init'){
   if(loading||engine)throw Error('Speech worker already initialized');
   if(!self.crossOriginIsolated||typeof SharedArrayBuffer!=='function')throw Error('Isolated speech worker required');
   if(!self.isSecureContext||!self.crypto?.subtle)throw Error('Secure HTTPS/localhost with SHA256 required');
   loading=true;startedInit=true;
   // Model is a user-selected local file transferred as ArrayBuffer, not uploaded or automatically fetched.
   if(!(m.model instanceof ArrayBuffer))throw Error("Local model bytes required");
   const model=new Uint8Array(m.model);
   if(model.byteLength!==MODEL_BYTES)throw Error('Wrong model size');
   // Same-origin pinned runtime only. No arbitrary URLs, no telemetry.
   const resp=await fetch(new URL('../asr/needle/needle.wasm',self.location.href),{credentials:'omit',redirect:'error',cache:'force-cache'});
   if(!resp.ok)throw Error('Speech runtime unavailable');
   if(Number(resp.headers.get('content-length'))>MAX_WASM)throw Error('Wrong runtime size');
   const reader=resp.body.getReader(),buf=new Uint8Array(WASM_BYTES);let used=0;
   try{for(;;){const {done,value}=await reader.read();if(done)break;if(used+value.length>buf.length)throw Error("Runtime size cap");buf.set(value,used);used+=value.length;}}finally{await reader.cancel().catch(()=>{});}
   if(used!==WASM_BYTES)throw Error("Wrong runtime size");
   const wasm=await verify(buf,WASM_BYTES,WASM_SHA,self.crypto.subtle);
   const module=await createNeedle({wasmBinary:wasm,print:()=>{},printErr:()=>{}});
   const candidate=new Engine(module);try{await candidate.load(model,self.crypto.subtle);}finally{model.fill(0);}engine=candidate;
   send({type:'ready',modelSha:MODEL_SHA,mode:'browser-local',workerIsolated:true});
  }else{
   if(!engine)throw Error('Speech engine not ready');
   if(m.type==='start'){engine.start(m.id);send({type:'started',id:m.id});}
   else if(m.type==='chunk'){
    const pcm=m.pcm;
    try{send({type:'partial',...engine.feed(m.id,m.seq,pcm)});}finally{if(pcm instanceof Float32Array)pcm.fill(0);}
   }else if(m.type==='endpoint'){
    const pcm=m.pcm;try{send({type:'final',...engine.endpoint(m.id,pcm)});}finally{if(pcm instanceof Float32Array)pcm.fill(0);}
   }else if(m.type==='end'){send({type:'final',...engine.end(m.id)});}
   else if(m.type==='cancel'){engine.cancel(m.id);send({type:'cancelled',id:m.id});}
  }
 }catch(e){
  // Error text contains no audio/transcript. A failed stream is never restarted silently.
  try{engine?.cancel(m.id);}catch{}
  send({type:'error',id:m.id,typeOfFailure:m.type,message:'Local speech operation failed. Restart the local worker.'});
 }finally{if(startedInit)loading=false;}
};

