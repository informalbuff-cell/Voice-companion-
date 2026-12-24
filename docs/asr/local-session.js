/* Main-thread adapter for existing VoiceCaptureProcessor 16k PCM16 frames.
 * No fetch/network/relay here. Caller may route FINAL TEXT only after separate consent.
 * Default endpoint-local; experimental streaming is opt-in and degrades future turns
 * to local endpoint mode when the worker cannot keep pace. Never falls back to audio upload.
 */
'use strict';
(function(root){
 const MODEL_BYTES=29742633, MAX_SAMPLES=25*16000, MIN_BATCH=16000, MAX_BATCH=32000;
 class LocalASRSession{
  constructor({worker,listen=()=>{},onError=()=>{}}){
   this.worker=worker;this.listen=listen;this.onError=onError;this.ready=false;this.serial=0;this.active=null;this.blocked=false;this.overloaded=false;this.closed=false;
   worker.onmessage=e=>this.message(e.data);worker.onerror=()=>this.fail();worker.onmessageerror=()=>this.fail();
  }
  async init(file){
   if(this.closed||this.ready||this.blocked||!file||file.size!==MODEL_BYTES)throw Error('Select the pinned local Telugu model (29.7 MB).');
   this.blocked=true;const model=await file.arrayBuffer();if(this.closed){new Uint8Array(model).fill(0);return;}
   this.worker.postMessage({type:'init',model},[model]);
  }
  start(mode='endpoint'){
   if(!this.ready||this.closed||this.blocked||this.active)throw Error('Local ASR busy');
   if(mode!=='endpoint'&&mode!=='stream')throw Error('Unknown mode');
   if(this.overloaded)mode='endpoint';
   this.active={id:++this.serial,mode,frames:[],queued:0,total:0,seq:0,inFlight:false,started:mode==='endpoint',ended:false,finishing:false,lastSamples:0};
   if(mode==='stream')this.worker.postMessage({type:'start',id:this.active.id});
   return this.active.id;
  }
  append(frame){
   const s=this.active;
   if(!s||s.ended||!(frame instanceof Int16Array)||frame.length!==320)return false;
   if(s.total+frame.length>MAX_SAMPLES){this.cancel();this.onError('Local utterance is too long; try again.');return false;}
   // Copy existing VAD-owned frames; erase each copy when transferred/cancelled.
   s.frames.push(frame.slice());s.queued+=frame.length;s.total+=frame.length;
   this.pump();return true;
  }
  take(s,n){
   const out=new Float32Array(n);let i=0;
   while(i<n){const f=s.frames.shift();if(!f)throw Error('Buffer underflow');const use=Math.min(f.length,n-i);
    for(let j=0;j<use;j++)out[i+j]=f[j]/32768;i+=use;
    if(use<f.length)s.frames.unshift(f.slice(use));f.fill(0);}
   s.queued-=n;return out;
  }
  finish(){
   const s=this.active;if(!s||s.ended)return false;s.ended=true;
   if(!s.total){this.cancel();return false;}
   this.pump();return true;
  }
  pump(){
   const s=this.active;if(!s||!s.started||s.inFlight||s.finishing)return;
   if(s.mode==='endpoint'){
    if(!s.ended)return;
    const pcm=this.take(s,s.queued);s.finishing=true;this.worker.postMessage({type:'endpoint',id:s.id,pcm},[pcm.buffer]);return;
   }
   if(s.queued>=MIN_BATCH||(s.ended&&s.queued)){
    const n=Math.min(s.queued,MAX_BATCH),pcm=this.take(s,n);s.lastSamples=n;s.inFlight=true;
    this.worker.postMessage({type:'chunk',id:s.id,seq:s.seq++,pcm},[pcm.buffer]);return;
   }
   if(s.ended&&!s.queued){s.finishing=true;this.worker.postMessage({type:'end',id:s.id});}
  }
  message(m){
   if(this.closed||!m)return;
   if(m.type==='ready'){this.ready=true;this.blocked=false;this.listen(m);return;}
   if(m.type==='error'){this.fail();return;}
   if(m.type==='cancelled'){this.blocked=false;this.listen(m);return;}
   const s=this.active;if(!s||m.id!==s.id)return; // stale reply is never eligible
   if(m.type==='started'){s.started=true;this.pump();}
   else if(m.type==='partial'){
    s.inFlight=false;if(Number.isFinite(m.ms)&&m.ms>s.lastSamples/16)this.overloaded=true;
    this.listen({...m,mode:s.mode});this.pump();
   }else if(m.type==='final'){
    this.clear(s);this.active=null;
    // Caller may show local transcript. Network submission is separate; no automatic invocation.
    this.listen({...m,mode:s.mode});
   }
  }
  clear(s){for(const f of s.frames)f.fill(0);s.frames=[];s.queued=0;}
  cancel(){
   const s=this.active;if(!s)return;this.clear(s);this.active=null;
   if(s.mode==='stream'||s.finishing){this.blocked=true;this.worker.postMessage({type:'cancel',id:s.id});}
  }
  fail(){if(this.closed)return;if(this.active)this.clear(this.active);this.active=null;this.ready=false;this.closed=true;this.blocked=true;this.worker.terminate();this.onError('Local ASR unavailable; no audio was sent.');}
  close(){if(this.active)this.clear(this.active);this.active=null;this.ready=false;this.closed=true;this.worker.terminate();}
 }
 root.LocalASRSession=LocalASRSession;if(typeof module!=='undefined')module.exports={LocalASRSession};
})(globalThis);

