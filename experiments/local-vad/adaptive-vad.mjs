// Source-only local endpoint detector. No audio retained. Not enabled in the pilot.
export class AdaptiveEndpoint {
 constructor({frameMs=20,silenceMs=680,minSpeechMs=280,startFrames=3,maxMs=20000}={}){
 if(frameMs!==20||silenceMs<500||silenceMs>1500||minSpeechMs<200||minSpeechMs>1500||startFrames<2||startFrames>6||maxMs<1000||maxMs>25000)throw Error('Invalid VAD bounds');
 Object.assign(this,{frameMs,silenceMs,minSpeechMs,startFrames,maxMs});this.reset()
 }
 reset(){this.floor=.003;this.frames=0;this.voiceRun=0;this.voicedFrames=0;this.silentRun=0;this.speech=false;this.done=false;this.startedAt=null;this.endpointAt=null}
 push(frame){if(this.done)return{state:'ended',endpoint:false};if(!(frame instanceof Int16Array)||frame.length!==320)throw Error('Expected 20ms 16k PCM16');this.frames++;let energy=0;for(const sample of frame)energy+=(sample/32768)**2;const rms=Math.sqrt(energy/frame.length);const threshold=Math.max(.012,Math.min(.09,this.floor*3.0));const voiced=rms>threshold;
 if(!this.speech&&!voiced)this.floor=Math.max(.0015,Math.min(.035,.92*this.floor+.08*rms));
 if(voiced){this.voiceRun++;this.voicedFrames++;this.silentRun=0;if(!this.speech&&this.voiceRun>=this.startFrames){this.speech=true;this.startedAt=(this.frames-this.startFrames)*20}}
 else{this.voiceRun=0;if(this.speech)this.silentRun++;else this.voicedFrames=0}
 const speechDuration=this.voicedFrames*20;const elapsed=this.frames*20;const endpoint=this.speech&&speechDuration>=this.minSpeechMs&&this.silentRun*20>=this.silenceMs;
 if(endpoint||elapsed>=this.maxMs){this.done=true;this.endpointAt=elapsed;return{state:endpoint?'endpoint':'limit',endpoint,elapsedMs:elapsed,speechStartedAtMs:this.startedAt}}
 return{state:this.speech?'speaking':'waiting',endpoint:false,elapsedMs:elapsed,speechStartedAtMs:this.startedAt};
 }
}
