import {ordinarySentence} from '../conversation/ordinary.mjs';
export function validPcm(out){return out?.pcm instanceof Float32Array&&out.sampleRate===24000&&out.pcm.length>0&&out.pcm.length<=240000&&out.pcm.every(x=>Number.isFinite(x)&&Math.abs(x)<=1.0001)}
export async function runPaired({file,voices,makeLLM,tts,playback,alive,onPhase=()=>{},onWorker=()=>{},now=()=>performance.now()}){
 const check=()=>{if(!alive())throw Error('cancelled')},rows=[],answers=[];
 let engine=null;
 try{
   check();onPhase('Loading verified Telugu speech model…');const ready=await tts.load(voices,'te');check();if(ready?.language!=='te')throw Error('tts_not_ready');
   for(const threads of [1,2]){
     check();onPhase('Loading '+threads+'-thread path…');engine=makeLLM();onWorker(engine);const load=await engine.load(file,threads);check();
     if(!load?.verified||!load.isolated||load.requested!==threads||load.threaded!==(threads===2))throw Error('thread_path_unavailable');
     for(let index=0;index<3;index++){
       check();onPhase('Measuring '+threads+'-thread path, phrase '+(index+1)+' / 3…');
       let chunks=[],firstPcm=null,pcmAt=null,scheduled=null,active=true;
       try{
         const start=now(),r=await engine.holdout(index,m=>{
           check();if(!active||m.seq!==chunks.length+1||m.seq>2)throw Error('reply_rejected');
           const s=ordinarySentence(m.sentence);chunks.push(s);
           if(m.seq===1)firstPcm=tts.generate(s,'female').then(o=>{if(!active||!alive()){o?.pcm?.fill?.(0);return null}pcmAt=now();return o},()=>null);
         });
         check();if(!r?.nativeComplete||!r?.specificCue||!chunks.length||r.sentences!==chunks.length||r.text!==chunks.join(' '))throw Error('reply_rejected');
         const completeAt=now();const parity=threads===1||answers[index]===r.text;if(!parity)throw Error('reply_parity_failed');
         if(threads===1)answers[index]=r.text;
         const first=await firstPcm;check();if(!validPcm(first))throw Error('invalid_pcm');
         for(let i=0;i<chunks.length;i++){
           const out=i===0?first:await tts.generate(chunks[i],'female');
           try{check();if(!validPcm(out))throw Error('invalid_pcm');await playback.play(out.pcm,out.sampleRate,()=>{if(alive()&&active)scheduled??=now()})}
           finally{out?.pcm?.fill?.(0)}
         }
         check();if(scheduled===null||scheduled<completeAt)throw Error('audio_not_scheduled');
         rows.push({threads,index,verifiedPath:true,firstTokenMs:r.firstTokenMs,firstCompleteSentenceMs:r.firstSentenceMs,llmTotalMs:r.llmTotalMs,firstPcmMs:Math.round(pcmAt-start),firstScheduledMs:Math.round(scheduled-start),fullPlaybackMs:Math.round(now()-start),wholeReplyGate:true,parity});
       }finally{active=false;chunks.length=0;const late=await firstPcm?.catch(()=>null);late?.pcm?.fill?.(0)}
     }
     engine.stop();engine=null;onWorker(null);
   }
   check();const mean=threads=>Math.round(rows.filter(x=>x.threads===threads).reduce((a,r)=>a+r.firstScheduledMs,0)/3),one=mean(1),two=mean(2);
   return {status:'complete',stockRuntime:true,nativeThreadCountAvailable:false,qualityParity:rows.length===6&&rows.every(r=>r.parity),oneThreadMeanMs:one,twoThreadMeanMs:two,onsetReductionPct:one>0?Math.round((one-two)/one*1000)/10:null,rows};
 }finally{engine?.stop();onWorker(null);answers.fill('');answers.length=0}
}
