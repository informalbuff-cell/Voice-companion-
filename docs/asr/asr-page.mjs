import {CaptureController} from './capture-controller.mjs';
const $=id=>document.getElementById(id);
let session=null,capture=null,phase='unloaded',generation=0,loadTimer=null;
function status(t){$('status').textContent=t}
function controls(){
 const ready=phase==='ready'&&session?.ready, idle=capture?.state==='idle', can=!!ready&&idle&&!session.blocked;
 $('load').disabled=phase==='loading'||phase==='ready'||!$('model').files?.length;
 $('model').disabled=phase==='loading'||phase==='ready';
 $('start').disabled=!can||!$('consent').checked||document.hidden;
 $('stop').disabled=capture?.state!=='listening';
 $('cancel').disabled=!(capture&&capture.state!=='idle');
 $('stream').disabled=!idle||!ready;
 $('reset').disabled=phase==='unloaded';
}
function clear(){ $('transcript').textContent='No transcript.';$('pending').textContent='';}
function reset(message='Local model released. Audio and captions cleared.'){
 ++generation;clearTimeout(loadTimer);loadTimer=null;capture?.cancel();capture=null;session?.close();session=null;phase='unloaded';clear();$('model-status').textContent='Not loaded';status(message);$('meter').value=0;controls();
}
async function load(){
 if(phase!=='unloaded')return;
 if(!window.isSecureContext||!window.Worker||!window.WebAssembly||!navigator.mediaDevices?.getUserMedia){status('Secure HTTPS and a supported browser are required.');return}
 const file=$('model').files?.[0];if(!file)return;
 clear();const token=++generation;phase='loading';loadTimer=setTimeout(()=>{if(token===generation&&phase==='loading')reset('Local model load timed out. Nothing was sent.');},45000);$('model-status').textContent='Verifying and loading local model…';controls();
 try{
  const worker=new Worker(new URL('./worker.js',import.meta.url));
  session=new window.LocalASRSession({worker,listen:m=>{
   if(token!==generation)return;
   if(m.type==='ready'){
    clearTimeout(loadTimer);loadTimer=null;phase='ready';$('model-status').textContent='Pinned model verified and ready on this device.';status('Enable microphone consent to begin.');
    capture=new CaptureController({session,getMedia:()=>navigator.mediaDevices.getUserMedia({audio:{echoCancellation:true,noiseSuppression:true,autoGainControl:true},video:false}),makeContext:()=>new AudioContext(),makeNode:ctx=>new AudioWorkletNode(ctx,'voice-capture',{numberOfInputs:1,numberOfOutputs:1,outputChannelCount:[1]}),allowed:()=>phase==='ready'&&$('consent').checked&&!document.hidden,onState:(s,t)=>{status(t);controls()},onMeter:v=>{$('meter').value=v}});
   }else if(m.type==='partial'){
    $('transcript').textContent=m.committed||'Recognizing locally…';$('pending').textContent=m.pending||'';
   }else if(m.type==='final'){
    $('transcript').textContent=m.committed||'No clear speech detected.';$('pending').textContent='';
    capture?.done();
   }else if(m.type==='cancelled'){status('Local microphone test cancelled.');}
   controls();
  },onError:()=>{if(token===generation)reset('Local speech worker failed. No audio was sent. Select the model and retry.')}});
  await session.init(file);
 }catch{if(token===generation)reset('Could not load local speech. Check the pinned model and browser.')}
}
$('load').onclick=load;
$('model').onchange=controls;
$('start').onclick=()=>{
 if(!session?.ready||!capture||capture.state!=='idle')return;
 clear();capture.start($('stream').checked?'stream':'endpoint').finally(controls);controls();
};
$('stop').onclick=()=>{capture?.finish();controls()};
$('cancel').onclick=()=>{capture?.cancel();clear();controls()};
$('clear').onclick=()=>{if(capture?.state!=='idle')capture?.cancel('Local test cleared.');clear();controls()};
$('reset').onclick=()=>reset();
$('consent').onchange=()=>{if(!$('consent').checked&&phase!=='unloaded')reset('Consent withdrawn. Local model released and captions cleared.');controls()};
document.addEventListener('visibilitychange',()=>{if(document.hidden&&phase!=='unloaded')reset('Page hidden. Local microphone and model released.');});
window.addEventListener('pagehide',()=>{if(phase!=='unloaded')reset()});
controls();

