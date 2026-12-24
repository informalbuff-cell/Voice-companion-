import{isolatedReady,routeRegistration,enableIsolation,revokeIsolation}from'./isolation.mjs';import{LabClient}from'./client.mjs';import{TtsClient}from'../unified/tts-client.mjs';import{PcmPlayback}from'../unified/playback.mjs';import{verifiedCached}from'../prep/core.mjs';import{runPaired}from'./compare.mjs';
const $=id=>document.getElementById(id);let registered=false,blocked=false,checking=true,busy=false,epoch=0,worker=null,tts=null,pb=null,cacheCtl=null,latest=null;
const consent=()=>$('consent').checked,ready=()=>{try{return isolatedReady(navigator,location.href,crossOriginIsolated,typeof SharedArrayBuffer==='function')}catch{return false}};
const alive=e=>epoch===e&&busy&&consent()&&ready()&&!document.hidden;
function render(){
 const isolated=ready();$('enable').disabled=checking||blocked||busy||!consent()||registered||isolated||!navigator.serviceWorker||navigator.hardwareConcurrency<2;
 $('reload').disabled=checking||busy||!registered||isolated;
 $('revoke').disabled=checking||!registered;
 $('run-local').disabled=checking||busy||!consent()||!isolated||$('llm-file').files.length!==1||$('tts-files').files.length!==5;
 $('run-cached').disabled=checking||busy||!consent()||!isolated||!navigator.storage?.getDirectory||!navigator.locks;
 $('llm-file').disabled=busy;$('tts-files').disabled=busy;$('cancel').disabled=!busy;
 $('isolation-state').textContent=checking?'Checking device…':blocked?'Another service worker or browser restriction blocks this lab. No change was made.':isolated?'Isolation ready. Two-thread path may be tested.':registered?'Isolation installed. Reload this lab before testing.':'Isolation off. Normal voice app is unchanged.';
}
async function registrationState(){checking=true;render();try{registered=!!await routeRegistration(navigator,location.href);blocked=false}catch{registered=false;blocked=true;$('run-status').textContent='This browser cannot establish a narrow lab scope. No change was made.'}finally{checking=false;render()}}
function clearResult(){latest=null;$('result').replaceChildren(document.createTextNode('Run the comparison to measure your device.'));delete $('result').dataset.metrics}
function dispose({clear=true,message=null}={}){epoch++;busy=false;cacheCtl?.abort();cacheCtl=null;worker?.stop();worker=null;tts?.dispose();tts=null;pb?.cancel();pb=null;$('llm-file').value='';$('tts-files').value='';if(clear)clearResult();if(message)$('run-status').textContent=message;render()}
function showResult(r){
 latest=r;const root=$('result');root.replaceChildren();const cards=document.createElement('div');cards.className='cards';
 for(const [label,ms]of [['Original 1-thread path',r.oneThreadMeanMs],['Selected 2-thread path',r.twoThreadMeanMs]]){const card=document.createElement('div');card.className='metric';const name=document.createElement('strong');name.textContent=label;const n=document.createElement('b');n.textContent=(ms/1000).toFixed(2)+' s';const sub=document.createElement('small');sub.textContent='Mean time to scheduled first audio (three fixed phrases)';card.append(name,n,sub);cards.append(card)}
 const line=document.createElement('p');line.className='summary';line.textContent=r.onsetReductionPct>0?r.onsetReductionPct.toFixed(1)+'% faster on this test':r.onsetReductionPct===0?'Same measured speed':'Two-thread path was slower on this device';const note=document.createElement('p');note.textContent='All six replies passed; three exact text pairs matched. Audio was scheduled only after complete reply checks. Stock runtime selected a threaded path; native thread count is not exposed here.';root.append(cards,line,note);root.dataset.metrics=JSON.stringify(r);
}
async function cachedInputs(signal){const names=['dhir.gguf','config.json','onnx_manifest.json','text_encoder.onnx','flow_decoder.onnx','vocoder.onnx'],files=[];for(const name of names){const file=await verifiedCached(name,{signal});if(!file)throw Error('missing_cache');files.push(file)}return{file:files.shift(),voices:files}}
async function run(mode){if($(mode==='cached'?'run-cached':'run-local').disabled)return;const e=++epoch;busy=true;clearResult();render();let file=null,voices=[];
 try{pb=new PcmPlayback(()=>new(window.AudioContext||window.webkitAudioContext)());await pb.prepare();if(!alive(e))return;
  if(mode==='cached'){$('run-status').textContent='Verifying prepared local files…';cacheCtl=new AbortController();const v=await cachedInputs(cacheCtl.signal);file=v.file;voices=v.voices}
  else{file=$('llm-file').files[0];voices=[...$('tts-files').files]}
  if(!alive(e))return;tts=new TtsClient({makeWorker:()=>new Worker(new URL('./tts-worker.mjs',import.meta.url),{type:'module'})});
  const result=await runPaired({file,voices,makeLLM:()=>new LabClient(),tts,playback:pb,alive:()=>alive(e),onPhase:s=>{if(alive(e))$('run-status').textContent=s},onWorker:w=>{if(alive(e))worker=w;else w?.stop()}});
  if(!alive(e))return;showResult(result);dispose({clear:false,message:'Comparison complete. All local model workers unloaded.'});
 }catch(err){if(epoch===e){const messages={missing_cache:'Prepared files are missing or invalid. Open model preparation or choose local files.',reply_parity_failed:'The two paths did not return identical validated text. No speed claim; models released.',thread_path_unavailable:'This browser did not select the requested threaded path. No speed claim.',local_runtime_failure:'Local model could not run on this device. Try a stronger device or normal lab.'};dispose({message:messages[err?.message]||'Diagnostic did not complete safely. All model workers were released.'})}}
 finally{file=null;voices.length=0}
}
$('enable').onclick=async()=>{if($('enable').disabled)return;checking=true;render();try{await enableIsolation(navigator,location.href);registered=true;$('run-status').textContent='Isolation installed. Reload the lab, then give consent again.'}catch{$('run-status').textContent='Could not enable isolated threading. No model was started.'}finally{checking=false;render()}};
$('reload').onclick=()=>{if(!$('reload').disabled)location.reload()};
$('revoke').onclick=async()=>{if($('revoke').disabled)return;dispose({message:'Models unloaded. Revoking this lab isolation…'});checking=true;render();try{await revokeIsolation(navigator,location.href);registered=false;location.reload()}catch{$('run-status').textContent='Could not revoke this lab registration automatically. Close this tab and retry.';checking=false;render()}};
$('run-local').onclick=()=>run('local');$('run-cached').onclick=()=>run('cached');$('cancel').onclick=()=>dispose({message:'Stopped. Model workers released.'});
$('consent').onchange=()=>{if(!consent())dispose({message:'Consent withdrawn. Model workers released.'});render()};
for(const id of ['llm-file','tts-files'])$(id).onchange=render;
document.addEventListener('visibilitychange',()=>{if(document.hidden)dispose({message:'Lab hidden; local model workers released.'})});window.addEventListener('pagehide',()=>dispose());
registrationState();
