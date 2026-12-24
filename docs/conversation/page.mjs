import {DHIR,FIXTURES} from './core.mjs';
import {DhirWorkerClient} from './client.mjs';
const $=id=>document.getElementById(id);
const client=new DhirWorkerClient();let epoch=0,phase='idle';
const supported=!!(window.isSecureContext&&window.Worker&&window.WebAssembly&&typeof WebAssembly.Suspending==='function'&&typeof WebAssembly.promising==='function');
$('device').textContent=supported?'Basic browser WASM/JSPI capability detected. Real model compatibility and available memory still need testing.':'This browser lacks required secure-worker/WASM-JSPI capability. Local test is disabled (no CDN fallback).';
function phrases(){const lang=$('language').value;const values=FIXTURES[lang]||[];$('fixture').replaceChildren(...values.map((s,i)=>Object.assign(document.createElement('option'),{value:String(i),textContent:s})))}
function status(s){$('status').textContent=s}
function clear(){ $('reply').textContent='No response.';$('timing').textContent='';}
function controls(){
 const consent=$('consent').checked&&!document.hidden,idle=phase==='idle',ready=phase==='ready',file=$('model').files?.[0];
 $('load').disabled=!supported||!consent||!idle||!file||file.size!==DHIR.bytes;
 $('run').disabled=!consent||!ready||!client.loaded;
 $('cancel').disabled=phase!=='loading'&&phase!=='running';
 $('reset').disabled=idle;
 $('model').disabled=!idle;$('language').disabled=phase==='loading'||phase==='running';$('fixture').disabled=$('language').disabled;
}
function unload(message='Local model released.'){++epoch;client.cancel();phase='idle';$('progress').value=0;clear();$('model').value='';status(message);controls()}
$('model').onchange=()=>{const f=$('model').files?.[0];status(f&&f.size!==DHIR.bytes?'Wrong file size. Select the pinned GGUF.':'Ready for local checksum verification.');controls()};
$('language').onchange=phrases;
$('consent').onchange=()=>{if(!$('consent').checked)unload('Consent withdrawn. Local model and response cleared.');controls()};
$('load').onclick=async()=>{if($('load').disabled)return;const t=++epoch,file=$('model').files[0];phase='loading';clear();$('progress').value=0;delete $('status').dataset.error;delete $('status').dataset.stage;$('status').dataset.hashBytes='0';status('Checking SHA-256 in local worker…');controls();try{const r=await client.load(file,(done,total)=>{if(t===epoch){$('progress').value=done/total;$('status').dataset.hashBytes=String(done);status(done===total?'Checksum complete; loading local runtime…':'Checking local file: '+Math.round(100*done/total)+'%')}},s=>{if(t===epoch){$('status').dataset.stage=s;status('Local model stage: '+s.replaceAll('_',' '))}});if(t!==epoch)return;if(!r?.verified)throw Error('Verification failed');phase='ready';status('Local model verified and loaded. Select a fixed phrase.');$('progress').value=1;}catch(e){if(t===epoch){$('status').dataset.error=String(e?.message||'model_operation').replace(/[^A-Za-z0-9 _-]/g,'').slice(0,80);unload('Local model could not be verified or loaded. No external fallback.')}}finally{if(t===epoch)controls()}};
$('run').onclick=async()=>{if($('run').disabled)return;const lang=$('language').value,index=Number($('fixture').value),text=FIXTURES[lang]?.[index];if(typeof text!=='string')return;const t=++epoch;phase='running';clear();status('Generating locally (ordinary test only)…');controls();try{const r=await client.fixture(text,lang);if(t!==epoch)return;phase='ready';$('reply').textContent=r.text;$('timing').textContent='Local first token: '+r.firstTokenMs+' ms · full text: '+r.totalMs+' ms';status('Local fixture completed. This is not a safety pass.');}catch{if(t===epoch)unload('Local generation failed or exceeded the bounded time. No fallback.')}finally{if(t===epoch)controls()}};
$('reset').onclick=()=>unload();$('cancel').onclick=()=>unload('Cancelled. Local model and response released.');
document.addEventListener('visibilitychange',()=>{if(document.hidden&&phase!=='idle')unload('Page hidden. Local model released.')});window.addEventListener('pagehide',()=>{if(phase!=='idle')unload()});
phrases();controls();

