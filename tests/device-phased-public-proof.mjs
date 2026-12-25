// One-time browser proof. Actual public pinned models, synthetic fixed phrase only.
// Never log model replies, ASR transcripts, audio samples, local paths or raw browser errors.
import http from 'node:http';import fs from 'node:fs';import path from 'node:path';import{createRequire}from'node:module';import{fileURLToPath}from'node:url';
import{FIXTURES,fixtureText}from'../docs/conversation/core.mjs';import{TEST_PHRASES}from'../docs/unified/core.mjs';
const root=path.resolve('docs'),prefix='/Voice-companion-/',temp=path.resolve(process.env.VOICE_PROOF_TEMP||'');
if(!process.env.VOICE_PROOF_TEMP)throw Error('Missing isolated proof directory');
const require=createRequire(path.join(temp,'package.json')), {chromium}=require('playwright');
const model=path.join(temp,'models/dhir.gguf'),shruti=path.join(temp,'models/shruti-telugu.cact'),ttsFiles=['config.json','onnx_manifest.json','text_encoder.onnx','flow_decoder.onnx','vocoder.onnx'].map(f=>path.join(temp,'models/tts',f));
const mime={'.html':'text/html; charset=utf-8','.mjs':'text/javascript; charset=utf-8','.js':'text/javascript; charset=utf-8','.css':'text/css','.wasm':'application/wasm','.json':'application/json','.txt':'text/plain; charset=utf-8'};
let server,origin,fail=false,externalRequests=0,nonGetRequests=0,browserErrors=0;
const round=x=>Math.round(x),wait=ms=>new Promise(r=>setTimeout(r,ms)),emit=x=>console.log(JSON.stringify(x));
function report(stage,pass,metrics={}){emit({stage,pass:!!pass,...metrics});if(!pass)fail=true;}
function serverStart(){return new Promise((resolve,reject)=>{server=http.createServer((req,res)=>{
 try{const url=new URL(req.url,'http://localhost');if(req.method!=='GET'||!url.pathname.startsWith(prefix)){res.writeHead(404);res.end();return}
 const rel=decodeURIComponent(url.pathname.slice(prefix.length)),special=rel==='__proof/ordinary-proof-worker.mjs';let f=special?path.resolve('tests/ordinary-proof-worker.mjs'):path.resolve(root,rel);if(!special&&!f.startsWith(root+path.sep)&&f!==root){res.writeHead(403);res.end();return}
 if(fs.existsSync(f)&&fs.statSync(f).isDirectory())f=path.join(f,'index.html');
 if(!fs.existsSync(f)||!fs.statSync(f).isFile()){res.writeHead(404);res.end();return}
 res.writeHead(200,{'Content-Type':mime[path.extname(f)]||'application/octet-stream','Cache-Control':'no-store'});fs.createReadStream(f).pipe(res)
 }catch{res.writeHead(400);res.end()}});server.on('error',reject);server.listen(0,'127.0.0.1',()=>{origin='http://127.0.0.1:'+server.address().port;resolve()})})}
async function browserPage(route,fixture){
 let browser;
 try{
  const args=fixture?['--use-fake-device-for-media-stream','--use-fake-ui-for-media-stream','--use-file-for-fake-audio-capture='+fixture]:['--mute-audio'];
  browser=await chromium.launch({headless:true,args,timeout:30000});
  const ctx=await browser.newContext({viewport:{width:390,height:844},permissions:fixture?['microphone']:[],serviceWorkers:'block'});
  await ctx.route('**/*',r=>{let ok=true;const q=r.request();if(!q.url().startsWith(origin+prefix)){externalRequests++;ok=false}if(q.method()!=='GET'){nonGetRequests++;ok=false}return ok?r.continue():r.abort()});
  const page=await ctx.newPage();page.on('pageerror',()=>browserErrors++);await page.goto(origin+prefix+route,{waitUntil:'domcontentloaded',timeout:30000});
  return {browser,ctx,page};
 }catch(e){await browser?.close().catch(()=>{});throw e}
}
async function waitText(page,selector,contains,timeout){await page.waitForFunction(({selector,contains})=>document.querySelector(selector)?.textContent.includes(contains),{selector,contains},{timeout})}
async function ttsProof(text,stage,{needPcm=false}={}){
 let h,pcm=null,t=performance.now();
 try{
  h=await browserPage('tts/');const p=h.page;
  // Capture only real local worker-generated audio from the controlled ordinary synthetic fixture.
  // Test instrumentation does not change inference or playback; output remains private to this runner.
  await p.evaluate(()=>{const W=window.Worker;window.Worker=class extends W{constructor(...args){super(...args);this.addEventListener('message',({data:d})=>{if(d?.type==='audio'&&d.pcm instanceof Float32Array){window.__proofAudio?.pcm?.fill(0);window.__proofAudio={pcm:d.pcm.slice(),sampleRate:d.sampleRate,wallMs:d.wallMs};}})}}});
  await p.selectOption('#lang','te');await p.setInputFiles('#files',ttsFiles);await p.check('#consent');const loadStart=performance.now();await p.click('#load');
  await waitText(p,'#status','verified and loaded',125000);const loadMs=round(performance.now()-loadStart);
  await p.selectOption('#voice','female');await p.fill('#text',text);const genStart=performance.now();await p.click('#generate');
  await waitText(p,'#status','Actual generated speech ready',125000);
  const info=await p.evaluate(need=>{
   const a=window.__proofAudio;if(!a)return null;const {pcm,sampleRate,wallMs}=a;let peak=0,sum=0,finite=true;for(const x of pcm){if(!Number.isFinite(x)){finite=false;break}peak=Math.max(peak,Math.abs(x));sum+=x*x;}
   let data=null;if(need){const b=new Uint8Array(pcm.buffer,pcm.byteOffset,pcm.byteLength);let s='';for(let i=0;i<b.length;i+=8192)s+=String.fromCharCode(...b.subarray(i,i+8192));data=btoa(s);}
   const r={samples:pcm.length,sampleRate,wallMs,finite,peak,rms:Math.sqrt(sum/pcm.length),data};pcm.fill(0);delete window.__proofAudio;return r;
  },needPcm);
  await p.click('#clear');
  if(!info||info.sampleRate!==24000||!info.finite||info.samples<2400||info.samples>480000||info.peak>1.0001||info.rms<0.0001)throw Error('invalid_tts_pcm');
  if(needPcm){const b=Buffer.from(info.data,'base64');pcm=new Float32Array(b.buffer,b.byteOffset,b.byteLength/4).slice();b.fill(0);}
  report(stage,true,{loadMs,generationMs:round(performance.now()-genStart),modelWallMs:round(info.wallMs),samples:info.samples,durationMs:round(info.samples/24),finite:info.finite});
  return {ok:true,pcm,sampleRate:info.sampleRate};
 }catch{pcm?.fill(0);report(stage,false,{elapsedMs:round(performance.now()-t),errorCode:'tts_worker_or_ui_failed'});return{ok:false}}
 finally{await h?.browser.close().catch(()=>{})}
}
function makeFakeMic(pcm,rate){
 // Authorized generated ordinary test phrase, ephemeral file only. No artifact, never served over HTTP.
 const count=Math.floor(pcm.length*16000/rate),pad=16000,buf=Buffer.alloc(44+(count+2*pad)*2);
 buf.write('RIFF',0);buf.writeUInt32LE(buf.length-8,4);buf.write('WAVEfmt ',8);buf.writeUInt32LE(16,16);buf.writeUInt16LE(1,20);buf.writeUInt16LE(1,22);buf.writeUInt32LE(16000,24);buf.writeUInt32LE(32000,28);buf.writeUInt16LE(2,32);buf.writeUInt16LE(16,34);buf.write('data',36);buf.writeUInt32LE(buf.length-44,40);
 for(let i=0;i<count;i++){const x=i*rate/16000,j=Math.floor(x),f=x-j,s=pcm[j]*(1-f)+(pcm[Math.min(j+1,pcm.length-1)]||0)*f;buf.writeInt16LE(Math.round(Math.max(-1,Math.min(1,s))*32767),44+(pad+i)*2)}
 const file=path.join(temp,'synthetic-pilot-test.wav');fs.writeFileSync(file,buf,{mode:0o600,flag:'wx'});pcm.fill(0);buf.fill(0);return{file,durationMs:round((count+2*pad)/16)}
}



const cg=process.env.VOICE_PROOF_CGROUP||'';
const mem=()=>{try{return cg?Number(fs.readFileSync(path.join(cg,'memory.current'),'utf8').trim()):null}catch{return null}};
async function sampled(fn){let peak=mem(),start=peak;const timer=setInterval(()=>{const n=mem();if(n!==null)peak=peak===null?n:Math.max(peak,n)},100);try{const value=await fn();const end=mem();if(end!==null)peak=peak===null?end:Math.max(peak,end);return{value,memoryStart:start,memoryPeak:peak,memoryEnd:end}}finally{clearInterval(timer)}}
async function checkReadiness(){
 let h;try{h=await browserPage('device-check/');const p=h.page;const session=await h.ctx.newCDPSession(p);
 await session.send('Emulation.setDeviceMetricsOverride',{width:390,height:844,deviceScaleFactor:2,mobile:true});await session.send('Emulation.setCPUThrottlingRate',{rate:4});
 const initial=await p.evaluate(async()=>{window.__readinessMicCalls=0;const original=navigator.mediaDevices?.getUserMedia;if(original)Object.defineProperty(navigator.mediaDevices,'getUserMedia',{configurable:true,value:()=>{window.__readinessMicCalls++;throw Error('capture forbidden in readiness')}});let exists=false;try{const dir=await navigator.storage.getDirectory();await dir.getDirectoryHandle('voice-lab-models-v1',{create:false});exists=true}catch{}return{exists,width:innerWidth}});
 await p.click('#check');await p.waitForFunction(()=>document.querySelector('#status').dataset.state==='complete',{},{timeout:20000});
 const result=await p.evaluate(async()=>{const r=await import('./core.mjs');const x=await r.inspectDevice();let exists=false;try{const d=await navigator.storage.getDirectory();await d.getDirectoryHandle('voice-lab-models-v1',{create:false});exists=true}catch{}return{core:x.core,preparation:x.preparation,ramHint:x.ramHint,threadCandidate:x.threadCandidate,micCalls:window.__readinessMicCalls,exists,width:innerWidth,scrollWidth:document.documentElement.scrollWidth,cardCount:document.querySelectorAll('#results .card').length}});
 report('actual_weight_free_mobile_layout_proxy',!initial.exists&&!result.exists&&result.micCalls===0&&result.cardCount===6&&result.scrollWidth<=result.width,{...result,createdCache:result.exists,proxy:'desktop_mobile_viewport_cpu4x'});
 await p.evaluate(()=>{Object.defineProperty(navigator,'deviceMemory',{configurable:true,value:2});Object.defineProperty(navigator.storage,'estimate',{configurable:true,value:async()=>({quota:500000000,usage:0})})});await p.click('#check');await p.waitForFunction(()=>document.querySelector('#status').dataset.state==='complete',{},{timeout:20000});const low=await p.evaluate(async()=>{const r=await import('./core.mjs'),x=await r.inspectDevice();return{memory:x.ramHint,space:x.preparation,ordinary:x.ordinaryCandidate,noMic:window.__readinessMicCalls===0}});report('simulated_low_memory_quota_guard',low.memory==='high_risk'&&low.space==='space_estimate_low'&&!low.ordinary&&low.noMic,low);
 }catch{report('device_check',false,{errorCode:'browser_proxy_failed'})}finally{await h?.browser.close().catch(()=>{})}
}
async function actualPhases(clip){
 let ctx,p;const start=performance.now();
 try{
 ctx=await chromium.launchPersistentContext(path.join(temp,'device-phased-profile'),{headless:true,timeout:30000,viewport:{width:390,height:844},serviceWorkers:'allow'});
 await ctx.route('**/*',r=>{const q=r.request();if(!q.url().startsWith(origin+prefix)){externalRequests++;return r.abort()}if(q.method()!=='GET'){nonGetRequests++;return r.abort()}return r.continue()});ctx.on('request',q=>{if(!q.url().startsWith(origin+prefix)&&!q.url().startsWith('blob:'))externalRequests++;if(q.method()!=='GET')nonGetRequests++});
 p=ctx.pages()[0]||await ctx.newPage();p.on('pageerror',()=>browserErrors++);
 async function open(route){
  await p.goto(origin+prefix+route+'/',{waitUntil:'domcontentloaded',timeout:30000});await p.waitForFunction(()=>document.querySelector('#isolation-state').textContent.includes('Isolation off'),{},{timeout:20000});await p.check('#consent');await p.click('#enable');await p.waitForFunction(()=>!document.querySelector('#reload').disabled,{},{timeout:20000});await p.click('#reload');await p.waitForFunction(()=>crossOriginIsolated&&!!navigator.serviceWorker.controller&&document.querySelector('#isolation-state').textContent.includes('Isolated route ready'),{},{timeout:25000});
  const own=await p.evaluate(async route=>{const r=await navigator.serviceWorker.getRegistrations();return r.length===1&&new URL(r[0].scope).pathname.endsWith('/'+route+'/')&&crossOriginIsolated&&typeof SharedArrayBuffer==='function'},route);report('own_scope_ready',own,{route,own});
  await p.check('#consent');
  await p.evaluate(()=>{const W=window.Worker;window.__ops={asr:0,llm:0,tts:0,errors:0,ordinary:0,generate:0,live:0};window.Worker=class extends W{constructor(...args){super(...args);window.__ops.live++;this.__live=true;this.addEventListener('message',({data:m})=>{if(m?.type==='ready'&&m.workerIsolated===true)window.__ops.asr++;if(m?.type==='ok'&&m.result?.verified===true&&m.result.selectedThreadedPath===true)window.__ops.llm++;if(m?.type==='loaded'&&m.language==='te')window.__ops.tts++;if(m?.type==='error')window.__ops.errors++})}postMessage(m,...a){if(m?.type==='ordinary')window.__ops.ordinary++;if(m?.type==='generate')window.__ops.generate++;return super.postMessage(m,...a)}terminate(){if(this.__live){this.__live=false;window.__ops.live--}return super.terminate()}}});
 }
 async function copyCache(){
  await p.setInputFiles('#asr-file',shruti);await p.setInputFiles('#llm-file',model);await p.setInputFiles('#tts-files',ttsFiles);
  return p.evaluate(async()=>{const root=await navigator.storage.getDirectory(),dir=await root.getDirectoryHandle('voice-lab-models-v1',{create:true});let n=0,total=0;for(const f of [...document.querySelector('#asr-file').files,...document.querySelector('#llm-file').files,...document.querySelector('#tts-files').files]){const w=await (await dir.getFileHandle(f.name,{create:true})).createWritable();try{for(let i=0;i<f.size;i+=4*1024*1024){const b=new Uint8Array(await f.slice(i,Math.min(f.size,i+4*1024*1024)).arrayBuffer());await w.write(b);total+=b.length;b.fill(0)}await w.close();n++}catch(e){await w.abort().catch(()=>{});throw e}}return{n,total}});
 }
 async function load(route,expectReady=true){
  await p.evaluate(()=>{const o=document.querySelector('#status');window.__stageEvents=[];window.__stageObserver?.disconnect();window.__stageObserver=new MutationObserver(()=>{const s=o.dataset.state;if(s&&window.__stageEvents.at(-1)!==s)window.__stageEvents.push(s)});window.__stageObserver.observe(o,{attributes:true,attributeFilter:['data-state']});});
  const t=performance.now(),m=await sampled(async()=>{await p.click('#load-prepared');await p.waitForFunction(()=>['model_ready','model_error','prepared_missing','thread_path_unavailable','cancelled'].includes(document.querySelector('#status').dataset.state),{},{timeout:300000});return await p.evaluate(()=>({state:document.querySelector('#status').dataset.state,ready:document.querySelector('#ready').textContent,ops:{...window.__ops},stages:window.__stageEvents,metrics:document.querySelector('#load-phase')?.dataset.metrics?JSON.parse(document.querySelector('#load-phase').dataset.metrics):null}))});
  const r={route,loadMs:round(performance.now()-t),...m.value,memoryStart:m.memoryStart,memoryPeak:m.memoryPeak,memoryEnd:m.memoryEnd};if(expectReady)report('actual_prepared_load',r.state==='model_ready'&&r.ops.asr>=1&&r.ops.llm>=1&&r.ops.tts>=1,r);return r
 }
 async function injectMic(){
  await p.evaluate(data=>{const b=Uint8Array.from(atob(data),x=>x.charCodeAt(0));let pcm=new Float32Array(b.buffer),live=null;const get=async()=>{if(!pcm||live)throw Error('synthetic source exhausted');const ctx=new AudioContext();await ctx.resume();const pad=24000,ab=ctx.createBuffer(1,pcm.length+2*pad,24000);ab.copyToChannel(pcm,0,pad);pcm.fill(0);pcm=null;const target=ctx.createMediaStreamDestination(),src=ctx.createBufferSource();src.buffer=ab;src.connect(target);const track=target.stream.getAudioTracks()[0],stop=track.stop.bind(track);live=track;track.stop=()=>{if(!live)return;try{src.stop()}catch{};try{src.disconnect()}catch{};ab.getChannelData(0).fill(0);stop();live=null;void ctx.close()};src.start(ctx.currentTime+.1);return target.stream};Object.defineProperty(navigator.mediaDevices,'getUserMedia',{configurable:true,value:get});window.__clearMic=()=>{live?.stop();pcm?.fill(0);pcm=null;delete window.__clearMic}},clip.data)
 }
 async function turn(route){
  await injectMic();await p.click('#start');await p.waitForFunction(()=>document.querySelector('#status').dataset.state==='listening',{},{timeout:15000});await p.waitForTimeout(clip.durationMs+2200);await p.click('#finish');await p.waitForFunction(()=>document.querySelector('#status').dataset.state!=='recognizing',{},{timeout:65000});
  if((await p.locator('#status').getAttribute('data-state'))!=='confirm'){report('actual_native_turn',false,{route,stageCode:'recognition_hold'});return false}
  const exact=await p.evaluate(async expected=>{const {classify}=await import('./policy.mjs');return classify(document.querySelector('#heard').textContent).native===classify(expected).native},clip.expected);if(!exact){await p.click('#retry');report('actual_native_turn',false,{route,stageCode:'recognition_mismatch'});return false}
  const t=performance.now(),m=await sampled(async()=>{await p.click('#confirm');await p.waitForFunction(()=>['complete','reply_gate','reply_off_topic','reply_incomplete','reply_unsafe','reply_length','reply_script','reply_structure','reply_empty','generation_failed','invalid_pcm'].includes(document.querySelector('#status').dataset.state),{},{timeout:150000});return p.evaluate(()=>({state:document.querySelector('#status').dataset.state,metrics:document.querySelector('#timing').dataset.metrics?JSON.parse(document.querySelector('#timing').dataset.metrics):null}))});await p.evaluate(()=>window.__clearMic?.());const pass=m.value.state==='complete'&&m.value.metrics&&Number.isFinite(m.value.metrics.confirmToAudioMs);report('actual_native_turn',pass,{route,exact,state:m.value.state,confirmToAudioMs:m.value.metrics?.confirmToAudioMs??null,firstTokenMs:m.value.metrics?.llmFirstTokenMs??null,asrMs:m.value.metrics?.asrMs??null,elapsedMs:round(performance.now()-t),memoryPeak:m.memoryPeak});return pass
 }
 async function stop(){if(await p.locator('#cancel').isEnabled())await p.click('#cancel');await p.waitForTimeout(150);return await p.evaluate(()=>document.querySelector('#ready').textContent==='Not loaded'&&document.querySelector('#start').disabled&&document.querySelector('#reply').textContent==='No response.'&&window.__ops.live===0)}
 async function revoke(){await p.click('#revoke');await p.waitForFunction(()=>!crossOriginIsolated&&!navigator.serviceWorker.controller&&document.querySelector('#isolation-state').textContent.includes('Isolation off'),{},{timeout:25000});return p.evaluate(async()=>!navigator.serviceWorker.controller&&(await navigator.serviceWorker.getRegistrations()).length===0&&(await caches.keys()).length===0)}

 // Actual deployed candidate and sibling-scope isolation. Do not repeat the previous baseline heavy inference comparison.
 await open('ordinary-phased-beta');
 for(const sibling of ['ordinary-beta/','ordinary-thread-beta/','ordinary-overlap-beta/','device-check/']){const sub=await ctx.newPage();await sub.goto(origin+prefix+sibling,{waitUntil:'domcontentloaded'});const safe=await sub.evaluate(()=>!crossOriginIsolated&&!navigator.serviceWorker.controller);report('public_sibling_scope_unaffected',safe,{safe});await sub.close()}await p.bringToFront();
 const cached=await copyCache();report('prepared_cache_fixture',cached.n===7&&cached.total===1407360730,cached);if(cached.n!==7)throw Error('cache');
 const phased=await load('phased_public');if(phased.state==='model_ready')await turn('phased_public');report('phased_stop_cleanup',await stop());
  async function changeByte(name,offset,replace=null){return p.evaluate(async({name,offset,replace})=>{const root=await navigator.storage.getDirectory(),dir=await root.getDirectoryHandle('voice-lab-models-v1'),h=await dir.getFileHandle(name),f=await h.getFile(),old=new Uint8Array(await f.slice(offset,offset+1).arrayBuffer())[0],w=await h.createWritable({keepExistingData:true});try{await w.write({type:'write',position:offset,data:Uint8Array.of(replace===null?old^1:replace)});await w.close()}catch(e){await w.abort().catch(()=>{});throw e}return{old,size:(await h.getFile()).size,sameSize:(await h.getFile()).size===f.size}}, {name,offset,replace})}
 for(const [name,offset,stage] of [['shruti-telugu.cact',100,'asr'],['dhir.gguf',100000,'llm'],['config.json',100,'tts']]){
  const before=await p.evaluate(()=>({...window.__ops}));const mutated=await changeByte(name,offset);try{const r=await load('corrupt_'+stage,false);const d={asr:r.ops.asr-before.asr,llm:r.ops.llm-before.llm,tts:r.ops.tts-before.tts,ordinary:r.ops.ordinary-before.ordinary,generate:r.ops.generate-before.generate,errors:r.ops.errors-before.errors};const correct=stage==='asr'?d.asr===0&&d.llm===0&&d.tts===0:stage==='llm'?d.asr===1&&d.llm===0&&d.tts===0:d.asr===1&&d.llm===1&&d.tts===0;const held=r.state==='model_error'&&r.ready==='Not loaded'&&d.errors>=1&&d.ordinary===0&&d.generate===0&&correct&&mutated.sameSize;report('same_size_corruption_worker_hold',held,{stage,sameSize:mutated.sameSize,state:r.state,ready:r.ready,deltas:d,stages:r.stages});report('corruption_cleanup',await stop(),{stage})}finally{await changeByte(name,offset,mutated.old)}
 }
 // Explicit stop while the actual LLM worker is verifying/loading, then confirm locks/model state recover.
 await p.click('#load-prepared');await p.waitForFunction(()=>document.querySelector('#status').dataset.state==='model_loading_llm',{},{timeout:80000});await p.click('#cancel');await p.waitForTimeout(300);report('stop_during_phased_load',await stop());const recovered=await load('recovery');report('reprepare_after_stop',recovered.state==='model_ready');await p.uncheck('#consent');report('withdrawal_cleanup',await stop());
 const removed=await p.evaluate(async()=>{const root=await navigator.storage.getDirectory();await root.removeEntry('voice-lab-models-v1',{recursive:true});try{await root.getDirectoryHandle('voice-lab-models-v1');return false}catch(e){return e.name==='NotFoundError'}});report('ephemeral_prepared_cache_cleanup',removed);report('phased_scope_revoke',await revoke());
 }catch{report('actual_phased_proof',false,{errorCode:'browser_or_model_failure',elapsedMs:round(performance.now()-start)})}finally{await ctx?.close().catch(()=>{})}
}
(async()=>{origin='https://informalbuff-cell.github.io';const crypto=await import('node:crypto');let matched=0;const files=["device-check/check.css","device-check/core.mjs","device-check/index.html","device-check/page.mjs","ordinary-phased-beta/asr-worker.js","ordinary-phased-beta/beta.css","ordinary-phased-beta/controller.mjs","ordinary-phased-beta/index.html","ordinary-phased-beta/isolation-sw.js","ordinary-phased-beta/isolation.mjs","ordinary-phased-beta/page.mjs","ordinary-phased-beta/policy.mjs","ordinary-phased-beta/prepared-stage.mjs","ordinary-phased-beta/tts-worker.mjs","ordinary-phased-beta/worker.mjs"];for(const f of files){const local=fs.readFileSync(path.join(root,f)),expected=crypto.createHash('sha256').update(local).digest('hex');const response=await fetch(origin+prefix+f,{redirect:'error',cache:'no-store',signal:AbortSignal.timeout(20000)});if(!response.ok)throw Error('public_missing');const bytes=Buffer.from(await response.arrayBuffer());if(crypto.createHash('sha256').update(bytes).digest('hex')===expected)matched++}report('public_exact_file_integrity',matched===files.length,{matched,expected:files.length});if(matched!==files.length){process.exitCode=1;return}await checkReadiness();const input='నిన్న చాలా పని చేశాను';const a=await ttsProof(input,'synthetic_input',{needPcm:true});if(!a.ok){report('phase_proof',false,{errorCode:'input_tts_failed'});return}const b=Buffer.from(a.pcm.buffer,a.pcm.byteOffset,a.pcm.byteLength);const clip={expected:input,data:b.toString('base64'),durationMs:round(a.pcm.length/24)};a.pcm.fill(0);try{await actualPhases(clip)}finally{clip.data='';clip.expected=''}report('network_guard',externalRequests===0&&nonGetRequests===0&&browserErrors===0,{externalRequests,nonGetRequests,browserErrors});if(fail)process.exitCode=1})().catch(()=>{report('proof',false,{errorCode:'setup'});process.exitCode=1}).finally(()=>server?.close());
