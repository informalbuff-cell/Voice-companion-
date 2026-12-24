// Lifecycle-only controller for actual browser microphone. No network; all PCM stays local.
export class CaptureController {
 constructor({session,getMedia,makeContext,makeNode,allowed=()=>true,onState=()=>{},onMeter=()=>{},timeout=10000,maxMs=20000}){
  Object.assign(this,{session,getMedia,makeContext,makeNode,allowed,onState,onMeter,timeout,maxMs});
  this.serial=0;this.stream=null;this.ctx=null;this.source=null;this.node=null;this.sink=null;this.timer=null;this.cancelWait=null;this.state='idle';
 }
 emit(state,message){this.state=state;this.onState(state,message)}
 valid(epoch){return epoch===this.serial&&this.allowed()}
 cleanup(){
  clearTimeout(this.timer);this.timer=null;
  if(this.cancelWait){this.cancelWait();this.cancelWait=null}
  if(this.node){try{this.node.port.onmessage=null;this.node.disconnect()}catch{}}
  for(const n of [this.source,this.sink])try{n?.disconnect()}catch{}
  this.node=null;this.source=null;this.sink=null;
  if(this.stream){for(const t of this.stream.getTracks())try{t.stop()}catch{}this.stream=null;}
  const ctx=this.ctx;this.ctx=null;if(ctx)try{Promise.resolve(ctx.close()).catch(()=>{})}catch{}
  this.onMeter(0);
 }
 async start(mode='endpoint'){
  if(this.state!=='idle'||!this.allowed())return false;
  const epoch=++this.serial;this.emit('starting','Waiting for local microphone permission…');
  let micTimer;
  try{
   const ctx=this.makeContext();this.ctx=ctx;
   // Resume on the user gesture; attach rejection handler before waiting on permission.
   const ready=Promise.resolve(ctx.resume()).then(()=>true,()=>false);
   let cancelled=false;
   const stopped=new Promise((resolve)=>{this.cancelWait=()=>{cancelled=true;resolve(null)}});
   const mic=Promise.resolve(this.getMedia()).then(stream=>{
    if(cancelled||!this.valid(epoch)){for(const t of stream.getTracks())t.stop();return null;}
    return stream;
   });
   const deadline=new Promise((_,reject)=>{micTimer=setTimeout(()=>reject(Error('Microphone permission timed out')),this.timeout)});
   const stream=await Promise.race([mic,deadline,stopped]);clearTimeout(micTimer);if(epoch===this.serial)this.cancelWait=null;
   if(!stream||!this.valid(epoch)){if(stream)for(const t of stream.getTracks())t.stop();if(epoch===this.serial)this.cancel('Microphone test cancelled.');return false;}
   this.stream=stream;
   if(!await ready)throw Error('Audio could not resume');
   if(!this.valid(epoch))return false;
   await ctx.audioWorklet.addModule(new URL('./capture-worklet.js',import.meta.url).href);
   if(!this.valid(epoch))return false;
   this.source=ctx.createMediaStreamSource(stream);this.node=this.makeNode(ctx);this.sink=ctx.createGain();this.sink.gain.value=0;
   this.session.start(mode);this.node.port.onmessage=({data:f})=>{
    if(!this.valid(epoch)||this.state!=='listening'||!(f instanceof Int16Array))return;
    let sum=0;for(const x of f)sum+=(x/32768)**2;this.onMeter(Math.min(1,Math.sqrt(sum/f.length)*4));
    if(!this.session.append(f))this.cancel('Local capture cap reached or input unavailable.');
   };
   for(const t of stream.getTracks())t.onended=()=>{if(epoch===this.serial)this.cancel('Microphone disconnected.')};
   this.source.connect(this.node);this.node.connect(this.sink);this.sink.connect(ctx.destination);
   this.emit('listening','Listening on this device…');
   this.timer=setTimeout(()=>this.finish('Time limit reached; recognizing locally…'),this.maxMs);return true;
  }catch(e){
   clearTimeout(micTimer);
   if(epoch===this.serial){++this.serial;this.cleanup();this.session.cancel();this.emit('idle',e?.name==='NotAllowedError'?'Microphone permission denied.':e?.message==='Microphone permission timed out'?'Microphone permission timed out.':'Could not start local microphone.');}
   return false;
  }finally{clearTimeout(micTimer);}
 }
 finish(message='Recognizing locally. This may take several seconds…'){
  if(this.state!=='listening')return false;++this.serial;this.cleanup();
  if(this.session.finish()){this.emit('processing',message);return true}
  this.emit('idle','No audio captured.');return false;
 }
 done(){if(this.state==='processing')this.emit('idle','Local recognition finished.');}
 cancel(message='Local microphone test cancelled.'){++this.serial;this.cleanup();this.session.cancel();this.emit('idle',message);}
}

