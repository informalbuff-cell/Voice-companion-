import {assessAsr,validateReply}from'./policy.mjs';
export class OrdinaryCall{
 constructor({ready,consent,capture,llm,tts,makeOverlap,playback,release,onState=()=>{},onHeard=()=>{},onResult=()=>{},now=()=>performance.now()}){Object.assign(this,{ready,consent,capture,llm,tts,makeOverlap,playback,release,onState,onHeard,onResult,now});this.epoch=0;this.active=null;this.last=null}
 current(c){return this.active===c&&c.epoch===this.epoch&&this.consent()}
 set(c,s){if(this.current(c)){c.state=s;this.onState(s)}}
 async start(voice='female'){if(this.active||!this.consent()||!this.ready()||!['male','female'].includes(voice))return false;const c={epoch:++this.epoch,state:'starting',voice};this.active=c;this.last=null;this.onHeard(null);this.onState(c.state);try{await this.playback.prepare();if(!this.current(c))return false;if(!await this.capture.start())throw Error('mic');if(!this.current(c))return false;c.id=this.capture.id();this.set(c,'listening');return true}catch{if(this.current(c))this.stop('mic_unavailable');return false}}
 markEndpoint(){const c=this.active;if(c?.state==='listening'){c.endpoint=this.now();this.set(c,'recognizing')}}
 finish(){if(this.active?.state!=='listening')return;this.markEndpoint();try{if(!this.capture.finish())throw Error('capture')}catch{this.stop('asr_failed')}}
 onFinal(e){const c=this.active;if(!c||!this.current(c)||c.state!=='recognizing'||e?.type!=='final'||c.id!==e.id)return false;this.capture.done();c.asrMs=Math.round(this.now()-c.endpoint);try{c.q=assessAsr(e);this.onHeard(c.q);this.set(c,'confirm');return true}catch(e){const code=/^(out_of_scope|unsupported_mixed_word|asr_[a-z_]+)$/.test(e.message)?e.message:'asr_uncertain';this.active=null;this.onHeard(null);this.onState(code);return false}}
 reject(){const c=this.active;if(!c||c.state!=='confirm')return;this.active=null;c.q=null;this.onHeard(null);this.onState('retry_ready')}
 async confirm(){
  const c=this.active;if(!c||!this.current(c)||c.state!=='confirm')return false;const start=this.now();this.set(c,'thinking');let out;
  try{
   const overlap=c.overlap=this.makeOverlap({voice:c.voice,alive:()=>this.current(c),now:this.now});
   const r=await this.llm.ordinary(c.q.text,m=>{if(!this.current(c))return;if(m.type==='first')overlap.offer(m);else if(m.type==='invalidate')overlap.invalidate(m)});
   if(!this.current(c))return false;const text=validateReply(r.text,c.q.intent),modelComplete=this.now();this.set(c,'synthesizing');
   out=await overlap.finish(text,c.q.intent,r.attempt);if(!this.current(c))return false;
   const pcmReady=this.now();if(!(out?.pcm instanceof Float32Array)||out.sampleRate!==24000||out.pcm.length<2400||out.pcm.length>480000||!out.pcm.every(v=>Number.isFinite(v)&&Math.abs(v)<=1.0001)||!out.pcm.some(v=>Math.abs(v)>.001))throw Error('invalid_pcm');
   let scheduledAt=null;await this.playback.play(out.pcm,24000,()=>{if(this.current(c)){scheduledAt=this.now();c.scheduled=Math.round(scheduledAt-start);this.set(c,'playing')}});
   if(!this.current(c)||!Number.isFinite(c.scheduled)||scheduledAt<modelComplete)return false;
   this.last={status:'complete',intent:c.q.intent,mixed:c.q.mixed,asrMs:c.asrMs,llmFirstTokenMs:r.firstTokenMs,llmTotalMs:r.totalMs,retryReason:r.retryReason??null,confirmToAudioMs:c.scheduled,ttsAfterWholeReplyMs:Math.round(pcmReady-modelComplete),wholeReplyGate:true,canonicalChunks:out.chunkCount,preSynthesisStarted:out.started,preSynthesisUsed:out.used,preSynthesisReason:out.reason,heldPcmCleared:overlap.candidate?.result==null};this.active=null;c.q=null;this.onHeard(null);this.onState('complete');this.onResult({text,metrics:this.last});return true
  }catch(e){if(this.current(c))this.stop(/^(reply_(?:empty|length|unsafe|script|structure|off_topic|incomplete)|invalid_pcm)$/.test(e.message)?e.message:'generation_failed');return false}
  finally{out?.pcm?.fill?.(0);c.overlap?.invalidate();c.overlap=null}
 }
 stop(code='cancelled'){this.epoch++;if(this.active){this.active.q=null;this.active.overlap?.cancel()}this.active=null;this.last=null;try{this.capture.cancel()}catch{}try{this.playback.cancel()}catch{}try{this.release()}catch{}this.onHeard(null);this.onState(code)}
 feedback(clarity,naturalness){if(!this.last||![clarity,naturalness].every(x=>Number.isInteger(x)&&x>=1&&x<=5))throw Error('ratings');return{schema:1,clarity,naturalness,replyLanguage:'te',latencyBand:this.last.confirmToAudioMs<=1000?'0–1s':this.last.confirmToAudioMs<=3000?'1–3s':this.last.confirmToAudioMs<=5000?'3–5s':'>5s'}}
}
