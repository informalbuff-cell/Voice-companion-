// Runs in a browser AudioWorklet. Resamples mono mic audio to 16 kHz PCM16
// with weighted averaging; transfers 20 ms frames, no retained audio recording.
class VoiceCaptureProcessor extends AudioWorkletProcessor {
 constructor(){super();this.phase=0;this.acc=0;this.frame=new Int16Array(320);this.idx=0}
 process(inputs,outputs){
  const x=inputs[0]?.[0];
  // The sink is silent: never route microphone audio back to the speaker.
  for(const ch of outputs[0]||[])ch.fill(0);
  if(!x)return true;
  const target=16000,source=sampleRate;
  for(let sample of x){
   if(!Number.isFinite(sample))sample=0;
   sample=Math.max(-1,Math.min(1,sample));
   let remaining=target;
   while(remaining>0){
    const use=Math.min(remaining,source-this.phase);
    this.acc+=sample*use;this.phase+=use;remaining-=use;
    if(this.phase>=source){
     const value=this.acc/source;
     this.frame[this.idx++]=Math.max(-32768,Math.min(32767,Math.round(value*32767)));
     this.acc=0;this.phase=0;
     if(this.idx===320){let f=this.frame;this.port.postMessage(f,[f.buffer]);this.frame=new Int16Array(320);this.idx=0}
    }
   }
  }
  return true
 }
}
registerProcessor('voice-capture',VoiceCaptureProcessor)
