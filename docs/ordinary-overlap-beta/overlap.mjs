// Test-only overlap controller: never exposes audio until final validated reply.
// All PCM is RAM-only and erased on mismatch, retry, rejection or cancellation.
export function validPcm(o){return o?.pcm instanceof Float32Array&&o.sampleRate===24000&&o.pcm.length>=2400&&o.pcm.length<=480000&&o.pcm.every(v=>Number.isFinite(v)&&Math.abs(v)<=1.0001)&&o.pcm.some(v=>Math.abs(v)>.001)}
function erase(o){o?.pcm?.fill?.(0)}
export class FirstChunkOverlap{
 constructor({enabled,generate,split,validate,seed,pauseSamples,alive=()=>true,stop=()=>{},now=()=>performance.now()}){Object.assign(this,{enabled,generate,split,validate,seed,pauseSamples,alive,stop,now});if((seed!==undefined&&(!Number.isInteger(seed)||seed<0||seed>4294967295))||!Number.isInteger(pauseSamples)||pauseSamples<0||pauseSamples>24000)throw Error('invalid_config');this.candidate=null;this.closed=false;this.offered=0;this.started=0}
 current(){return !this.closed&&this.alive()}
 offer(event){if(!this.current()||event?.attempt!==0||this.candidate||!this.enabled)return false;let sentence;try{sentence=this.validate(event.sentence,event.intent);const pieces=this.split(sentence);if(pieces.length!==1||pieces[0]!==sentence)throw Error('chunk_boundary')}catch{return false}
 this.offered++;const c={sentence,intent:event.intent,attempt:0,valid:true,start:this.now(),readyAt:null,result:null,promise:null};this.candidate=c;this.started++;
 c.promise=Promise.resolve().then(()=>{if(!c.valid||!this.current())return null;return this.generate(sentence,this.seed)}).then(out=>{if(!out)return null;if(!c.valid||!this.current()||!validPcm(out)){erase(out);return null}c.readyAt=this.now();c.result=out;return out},()=>null);return true
 }
 invalidate(event={attempt:0}){const c=this.candidate;if(c&&c.attempt===event.attempt){c.valid=false;erase(c.result);c.result=null}}
 async finish(text,intent,attempt){if(!this.current())throw Error('cancelled');let full,pieces;try{full=this.validate(text,intent);pieces=this.split(full)}catch(e){this.invalidate();throw e}
 const c=this.candidate;let eligible=false,reason='no_candidate';if(c){try{eligible=c.valid&&attempt===c.attempt&&intent===c.intent&&pieces.length===2&&pieces[0]===c.sentence&&this.validate(pieces[0],intent)===pieces[0]&&this.validate(pieces[1],intent)===pieces[1];reason=eligible?'eligible_two_chunks':'chunk_or_attempt_gate'}catch{eligible=false;reason='chunk_gate'}}
 if(eligible){const first=await c.promise;if(this.current()&&c.valid&&validPcm(first)){let second=null;try{second=await this.generate(pieces[1],this.seed===undefined?undefined:(this.seed+1)>>>0);if(!this.current()||!validPcm(second))throw Error('invalid_pcm');const total=first.pcm.length+this.pauseSamples+second.pcm.length;if(total>480000)throw Error('pcm_cap');const pcm=new Float32Array(total);pcm.set(first.pcm);pcm.set(second.pcm,first.pcm.length+this.pauseSamples);return{pcm,sampleRate:24000,used:true,reason,firstChunkStart:c.start,firstChunkReady:c.readyAt,offered:this.offered,started:this.started,chunkCount:pieces.length}}finally{erase(first);erase(second);this.invalidate()}}reason='candidate_failed'}
 this.invalidate();if(c)await c.promise;if(!this.current())throw Error('cancelled');const out=await this.generate(full,this.seed);if(!this.current()||!validPcm(out)){erase(out);throw Error('invalid_pcm')}return{pcm:out.pcm,sampleRate:24000,used:false,reason,firstChunkStart:c?.start??null,firstChunkReady:c?.readyAt??null,offered:this.offered,started:this.started,chunkCount:pieces.length}
 }
 cancel(){this.closed=true;this.invalidate();try{this.stop()}catch{}}
}
