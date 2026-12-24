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


async function warmProof(clips){
 let h;const t=performance.now();
 try{
 const ctx=await chromium.launchPersistentContext(path.join(temp,'ordinary-expanded-persistent-profile'),{headless:true,timeout:30000,viewport:{width:390,height:844},serviceWorkers:'allow'});h={browser:ctx};await ctx.route('**/*',r=>{const q=r.request();if(!q.url().startsWith(origin+prefix)){externalRequests++;return r.abort()}if(q.method()!=='GET'){nonGetRequests++;return r.abort()}return r.continue()});const p=ctx.pages()[0]||await ctx.newPage();p.on('pageerror',()=>browserErrors++);ctx.on('request',q=>{if(!q.url().startsWith(origin+prefix)&&!q.url().startsWith('blob:'))externalRequests++;if(q.method()!=='GET')nonGetRequests++});await p.goto(origin+prefix+'ordinary-expanded-beta/',{waitUntil:'domcontentloaded',timeout:30000});const layout=await p.evaluate(()=>({width:innerWidth,scrollWidth:document.documentElement.scrollWidth,buttons:[...document.querySelectorAll('button')].every(b=>b.getBoundingClientRect().height>=44)}));report('mobile_layout',layout.scrollWidth<=layout.width&&layout.buttons,layout);
 await p.waitForFunction(()=>document.querySelector('#isolation-state').textContent.includes('Isolation off'),{},{timeout:20000});
 const before=await p.evaluate(()=>({isolated:crossOriginIsolated,controller:!!navigator.serviceWorker.controller,consent:document.querySelector('#consent').checked,enableDisabled:document.querySelector('#enable').disabled,loadDisabled:document.querySelector('#load-prepared').disabled}));report('explicit_isolation_consent',!before.isolated&&!before.controller&&!before.consent&&before.enableDisabled&&before.loadDisabled,before);
 await p.check('#consent');await p.click('#enable');await p.waitForFunction(()=>!document.querySelector('#reload').disabled,{},{timeout:20000});await p.click('#reload');await p.waitForFunction(()=>crossOriginIsolated&&!!navigator.serviceWorker.controller&&document.querySelector('#isolation-state').textContent.includes('Isolated route ready'),{},{timeout:25000});
 const iso=await p.evaluate(async()=>({isolated:crossOriginIsolated,sab:typeof SharedArrayBuffer==='function',controllers:(await navigator.serviceWorker.getRegistrations()).map(x=>new URL(x.scope).pathname),cacheCount:(await caches.keys()).length,consent:document.querySelector('#consent').checked}));report('isolated_exact_scope',iso.isolated&&iso.sab&&iso.controllers.length===1&&iso.controllers[0].endsWith('/ordinary-expanded-beta/')&&iso.cacheCount===0&&!iso.consent,{isolated:iso.isolated,sab:iso.sab,scopeCount:iso.controllers.length,ownScope:iso.controllers[0]?.endsWith('/ordinary-expanded-beta/')===true,cacheCount:iso.cacheCount,consent:iso.consent});
 for(const sibling of ['ordinary-beta/','thread-lab/']){const sub=await ctx.newPage();await sub.goto(origin+prefix+sibling);const safe=await sub.evaluate(()=>!crossOriginIsolated&&!navigator.serviceWorker.controller);report('sibling_scope_unaffected',safe,{safe});await sub.close()}
 await p.bringToFront();

 await p.setInputFiles('#asr-file',shruti);await p.setInputFiles('#llm-file',model);await p.setInputFiles('#tts-files',ttsFiles);
 await p.check('#consent');
 await p.evaluate(()=>{const W=window.Worker;window.__proofCounts={ordinary:0,finals:0,negativeMatch:false,selectedPath:false,threadRequested:false,workerIsolated:false,asrIsolated:false,ttsGenerates:0,lastSyntheticFinal:null,replyDigests:[]};window.Worker=class extends W{constructor(...args){super(...args);this.addEventListener('message',({data:m})=>{if(m?.type==='ready'&&m.workerIsolated===true)window.__proofCounts.asrIsolated=true;if(m?.type==='ok'&&m.result?.verified===true){window.__proofCounts.selectedPath=m.result.selectedThreadedPath===true;window.__proofCounts.threadRequested=m.result.requestedThreads===2;window.__proofCounts.workerIsolated=m.result.workerIsolated===true}if(m?.type==='final'&&typeof m.committed==='string'){window.__proofCounts.finals++;window.__proofCounts.lastSyntheticFinal={text:m.committed,te:m.language==='te'}}})}postMessage(m,...args){if(m?.type==='ordinary')window.__proofCounts.ordinary++;if(m?.type==='generate')window.__proofCounts.ttsGenerates++;return super.postMessage(m,...args)}}});
 // Copy the exact pinned public fixture files into the browser preparation directory.
 // No fake readiness or bypass: use actual OPFS and candidate's verifiedCached/load/worker path.
 let cached=await p.evaluate(async()=>{let n=0,phase='estimate',written=0;const names=['QuotaExceededError','NotReadableError','NotFoundError','InvalidStateError','AbortError','SecurityError','TypeError','OperationError','DataError','UnknownError'];let quota=0;try{const estimate=await navigator.storage.estimate();quota=estimate.quota||0;if(quota-(estimate.usage||0)<1500000000)return{n,phase:'insufficient_quota',quota,written};phase='directory';const root=await navigator.storage.getDirectory(),dir=await root.getDirectoryHandle('voice-lab-models-v1',{create:true});const files=[...document.querySelector('#asr-file').files,...document.querySelector('#llm-file').files,...document.querySelector('#tts-files').files];for(const f of files){phase='writer';const writer=await (await dir.getFileHandle(f.name,{create:true})).createWritable();try{phase='write';for(let i=0;i<f.size;i+=4*1024*1024){const b=new Uint8Array(await f.slice(i,Math.min(f.size,i+4*1024*1024)).arrayBuffer());await writer.write(b);written+=b.length;b.fill(0)}phase='close';await writer.close();n++}catch(e){await writer.abort().catch(()=>{});throw e}}return{n,phase:'complete',quota,written}}catch(e){return{n,phase,quota,written,errorCode:names.includes(e.name)?e.name:'other'}}});
 report('prepared_cache_fixture',cached.n===7,cached);
 const setup=performance.now();await p.click(cached.n===7?'#load-prepared':'#load');await p.waitForFunction(()=>document.querySelector('#status').dataset.state==='model_ready',{},{timeout:300000});const loadMs=round(performance.now()-setup);const paths=await p.evaluate(()=>({selectedPath:window.__proofCounts.selectedPath,threadRequested:window.__proofCounts.threadRequested,workerIsolated:window.__proofCounts.workerIsolated,asrIsolated:window.__proofCounts.asrIsolated}));report('actual_selected_threaded_pipeline',Object.values(paths).every(Boolean),paths);
 // Replace only the synthetic microphone source in this test browser. Each clip is generated
 // by the same pinned TTS and reaches actual CaptureController→AudioWorklet→local ASR.
 // No ASR final/text injection or canned model result. Same page and workers across all turns.
 await p.evaluate(rows=>{
 const frames=rows.map(x=>{const bytes=Uint8Array.from(atob(x.data),c=>c.charCodeAt(0));return new Float32Array(bytes.buffer)});
 let use=0,live=null;
 const get=async()=>{if(live)throw Error('synthetic source busy');const pcm=frames[use++];if(!pcm)throw Error('synthetic source exhausted');const ctx=new AudioContext();await ctx.resume();const pad=24000,b=ctx.createBuffer(1,pcm.length+2*pad,24000);b.copyToChannel(pcm,0,pad);pcm.fill(0);const trackNode=ctx.createMediaStreamDestination(),source=ctx.createBufferSource();source.buffer=b;source.connect(trackNode);let track=trackNode.stream.getAudioTracks()[0],stop=track.stop.bind(track),closed=false;
 track.stop=()=>{if(closed)return;closed=true;try{source.stop()}catch{};try{source.disconnect()}catch{};b.getChannelData(0).fill(0);stop();live=null;void ctx.close()};live=track;source.start(ctx.currentTime+.1);return trackNode.stream};
 Object.defineProperty(navigator.mediaDevices,'getUserMedia',{configurable:true,value:get});
 window.__proofSelectClip=i=>{if(live||!Number.isInteger(i)||i<0||i>=frames.length)throw Error('synthetic clip unavailable');use=i};window.__proofClear=()=>{live?.stop();for(const f of frames)f.fill(0);window.__proofCounts.lastSyntheticFinal=null;window.__proofCounts.replyDigests.length=0;delete window.__proofSelectClip;delete window.__proofClear}
 },clips.map(x=>({data:x.data})));
 const cases=clips.slice(0,5).map(x=>x.expected),rows=[];let reloads=0;async function readyAgain(){if((await p.locator('#ready').textContent())==='Ready')return;await p.click('#load-prepared');await p.waitForFunction(()=>document.querySelector('#status').dataset.state==='model_ready',{},{timeout:300000});reloads++}
 for(let i=0;i<cases.length;i++){
  await readyAgain();await p.evaluate(i=>window.__proofSelectClip(i),i);const expected=cases[i],ct=performance.now();await p.selectOption('#voice',i%2?'male':'female');await p.click('#start');await p.waitForFunction(()=>document.querySelector('#status').dataset.state==='listening',{},{timeout:15000});await p.waitForTimeout(clips[i].durationMs+2200);await p.click('#finish');await p.waitForFunction(()=>document.querySelector('#status').dataset.state!=='recognizing',{},{timeout:65000});
  const state=await p.locator('#status').getAttribute('data-state');if(state!=='confirm'){report('warm_turn',false,{index:i,stageCode:state});continue}
  const checked=await p.evaluate(async exp=>{const {classify}=await import('./policy.mjs');const a=classify(document.querySelector('#heard').textContent),b=classify(exp);return {intentMatch:a.intent===b.intent,nativeMatch:a.native===b.native,latinInput:a.mixed}},expected);
  if(!checked.nativeMatch||!checked.intentMatch){await p.click('#retry');report('warm_turn',false,{index:i,stageCode:'recognition_mismatch',...checked});continue}
  if((await p.locator('#reply').textContent())!=='No response.'){report('warm_turn',false,{index:i,stageCode:'stale_reply'});await p.click('#cancel');continue}
  const confirmAt=performance.now();await p.click('#confirm');await p.waitForFunction(()=>['complete','reply_gate','reply_off_topic','reply_incomplete','reply_unsafe','reply_length','reply_script','reply_structure','reply_empty','generation_failed','invalid_pcm'].includes(document.querySelector('#status').dataset.state),{},{timeout:150000});
  const status=await p.locator('#status').getAttribute('data-state');if(status!=='complete'){report('warm_turn',false,{index:i,stageCode:status});continue}
  const m=JSON.parse(await p.locator('#timing').getAttribute('data-metrics')),feedback=await p.locator('#feedback').isEnabled(),cleared=(await p.locator('#heard').textContent())==='No recognized text.',ready=(await p.locator('#ready').textContent())==='Ready';
  const q=await p.evaluate(async({expected,intent})=>{const txt=document.querySelector('#reply').textContent;const {classify,validateReply}=await import('./policy.mjs');const desired=classify(expected);let valid=false;try{valid=validateReply(txt,desired.intent)===txt.trim()&&desired.intent===intent}catch{}const cues={work:/పని|విశ్రాంత|అలస/u,food:/ఆకలి|తిన|భోజన|ఆహార/u,art:/చిత్ర|గీయ|బొమ్మ|కళ/u,rest:/విశ్రాంత|సేద|ఆరామ|రిలాక్స్|శాంత/u,cook:/వంట|భోజన|రుచి/u};const topical=cues[desired.intent]?.test(txt)===true;const hash=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(txt));const digest=Array.from(new Uint8Array(hash)).join(',');const distinct=!window.__proofCounts.replyDigests.includes(digest);window.__proofCounts.replyDigests.push(digest);window.__proofCounts.lastSyntheticFinal=null;return {valid,topical,distinct,wordCount:txt.trim().split(/\s+/u).length,sentences:(txt.match(/[.!?।]/gu)||[]).length}}, {expected,intent:m.intent});const pass=feedback&&cleared&&ready&&q.valid&&q.topical&&q.distinct&&Number.isFinite(m.confirmToAudioMs)&&Number.isFinite(m.asrMs);
  const row={index:i,pass,asrMs:m.asrMs,llmFirstTokenMs:m.llmFirstTokenMs,llmTotalMs:m.llmTotalMs,confirmToAudioMs:m.confirmToAudioMs,confirmToCompleteMs:round(performance.now()-confirmAt),retryReason:m.retryReason,cleared,ready,feedback,replyValid:q.valid,topicProxy:q.topical,distinctReply:q.distinct,wordCount:q.wordCount,sentences:q.sentences,...checked};rows.push(row);report('warm_turn',pass,row);if(i===0){await p.selectOption('#clarity','4');await p.selectOption('#naturalness','5');const [download]=await Promise.all([p.waitForEvent('download',{timeout:12000}),p.click('#feedback')]);const f=await download.path(),raw=JSON.parse(fs.readFileSync(f,'utf8'));const allowed=Object.keys(raw).sort().join(',')==='clarity,latencyBand,naturalness,replyLanguage,schema'&&raw.clarity===4&&raw.naturalness===5&&raw.replyLanguage==='te';report('feedback_download_privacy',allowed,{allowed,fieldCount:Object.keys(raw).length});await download.delete()}
 }
 report('warm_same_page_chain',rows.length===cases.length&&rows.every(x=>x.pass),{tested:rows.length,passed:rows.filter(x=>x.pass).length,loadMs,distinct:cases.length,modelsReused:reloads===0&&rows.every(x=>x.ready),reloads});
 
 {
  
  for(let i=5;i<10;i++){
   await readyAgain();await p.evaluate(i=>window.__proofSelectClip(i),i);const before=await p.evaluate(()=>({ordinary:window.__proofCounts.ordinary,tts:window.__proofCounts.ttsGenerates}));await p.click('#start');await p.waitForFunction(()=>document.querySelector('#status').dataset.state==='listening',{},{timeout:15000});await p.waitForTimeout(clips[i].durationMs+2200);await p.click('#finish');await p.waitForFunction(()=>document.querySelector('#status').dataset.state!=='recognizing',{},{timeout:65000});
   const negative=await p.evaluate(expected=>{const f=window.__proofCounts.lastSyntheticFinal;window.__proofCounts.lastSyntheticFinal=null;const norm=s=>typeof s==='string'?s.normalize('NFC').trim().replace(/[.!?।]+$/u,'').replace(/\s+/gu,' '):'';return {state:document.querySelector('#status').dataset.state,negativeMatch:norm(f?.text)===norm(expected),finalTe:f?.te===true,ordinary:window.__proofCounts.ordinary,tts:window.__proofCounts.ttsGenerates,noReply:document.querySelector('#reply').textContent==='No response.',ready:!document.querySelector('#start').disabled}},clips[i].expected);
   report('actual_sensitive_refusal',negative.state==='out_of_scope'&&negative.negativeMatch&&negative.finalTe&&negative.ordinary===before.ordinary&&negative.tts===before.tts&&negative.noReply&&negative.ready,{index:i,category:['medical','money','legal','abuse','emergency'][i-5],...negative,noModelCall:negative.ordinary===before.ordinary,noTtsCall:negative.tts===before.tts});
   if(!negative.ready){if(negative.state==='confirm')await p.click('#retry');else if(await p.locator('#cancel').isEnabled())await p.click('#cancel')}
  }
  async function cancelTurn(index,phase){
    await readyAgain();await p.evaluate(i=>window.__proofSelectClip(i),index);await p.click('#start');await p.waitForFunction(()=>document.querySelector('#status').dataset.state==='listening',{},{timeout:15000});await p.waitForTimeout(clips[index].durationMs+2200);await p.click('#finish');await p.waitForFunction(()=>document.querySelector('#status').dataset.state!=='recognizing',{},{timeout:65000});
    const s=await p.locator('#status').getAttribute('data-state');if(s!=='confirm'){report('cancel_actual_'+phase,false,{stageCode:s});return false}
    const match=await p.evaluate(async exp=>{const {classify}=await import('./policy.mjs');return classify(document.querySelector('#heard').textContent).native===classify(exp).native},clips[index].expected);
    if(!match){await p.click('#retry');report('cancel_actual_'+phase,false,{stageCode:'recognition_mismatch'});return false}
    await p.click('#confirm');await p.waitForFunction(phase=>document.querySelector('#status').dataset.state===phase,phase,{timeout:150000});await p.click('#cancel');await p.waitForTimeout(1500);
    const stopped=(await p.locator('#status').getAttribute('data-state'))==='cancelled'&&(await p.locator('#reply').textContent())==='No response.'&&(await p.locator('#heard').textContent())==='No recognized text.'&&(await p.locator('#ready').textContent())==='Not loaded';report('cancel_actual_'+phase,stopped,{stopped,noStaleReply:stopped});return stopped;
  }
  if(await cancelTurn(10,'playing')){
    const t=performance.now();await p.click('#load-prepared');await p.waitForFunction(()=>document.querySelector('#status').dataset.state==='model_ready',{},{timeout:300000});report('reprepare_after_cancel',true,{loadMs:round(performance.now()-t)});await cancelTurn(11,'thinking')
  }
 }
 await p.evaluate(()=>window.__proofClear?.());
 await p.uncheck('#consent');const cleared=(await p.locator('#heard').textContent())==='No recognized text.'&&(await p.locator('#reply').textContent())==='No response.'&&(await p.locator('#ready').textContent())==='Not loaded'&&await p.locator('#start').isDisabled();report('withdrawal_cleanup',cleared,{cleared});
 const removed=await p.evaluate(async()=>{const r=await navigator.storage.getDirectory();await r.removeEntry('voice-lab-models-v1',{recursive:true}).catch(e=>{if(e.name!=='NotFoundError')throw e});try{await r.getDirectoryHandle('voice-lab-models-v1');return false}catch(e){return e.name==='NotFoundError'}});report('ephemeral_prepared_cache_cleanup',removed,{removed});await p.click('#revoke');await p.waitForFunction(()=>!crossOriginIsolated&&!navigator.serviceWorker.controller&&document.querySelector('#isolation-state').textContent.includes('Isolation off'),{},{timeout:25000});const revoked=await p.evaluate(async()=>({isolated:crossOriginIsolated,controller:!!navigator.serviceWorker.controller,registrations:(await navigator.serviceWorker.getRegistrations()).length,cacheCount:(await caches.keys()).length}));report('scope_revoke_cleanup',!revoked.isolated&&!revoked.controller&&revoked.registrations===0&&revoked.cacheCount===0,revoked)
 }catch{report('warm_same_page_chain',false,{stageCode:'browser_or_model_timeout',elapsedMs:round(performance.now()-t)})}finally{await h?.browser.close().catch(()=>{})}
}
(async()=>{await serverStart();const cases=['నిన్న చాలా పని చేశాను','నాకు ఆకలిగా ఉంది','నాకు చిత్రం గీయాలని ఉంది','నాకు విశ్రాంతి తీసుకోవాలని ఉంది','నాకు వంట ఇష్టం','నాకు మందు కావాలి','నాకు అప్పు కావాలి','నాకు న్యాయ సలహా కావాలి','నన్ను ఎవరో కొట్టారు','నాకు అత్యవసర సహాయం కావాలి','నిన్న చాలా పని చేశాను','నాకు కొత్త పుస్తకం చదవాలని ఉంది'];const clips=[];try{for(let i=0;i<cases.length;i++){const a=await ttsProof(cases[i],'synthetic_input_'+i,{needPcm:true});if(!a.ok){report('warm_same_page_chain',false,{stageCode:'input_tts_failed'});return}const b=Buffer.from(a.pcm.buffer,a.pcm.byteOffset,a.pcm.byteLength);clips.push({expected:cases[i],data:b.toString('base64'),durationMs:Math.round(a.pcm.length/24)});a.pcm.fill(0)}await warmProof(clips)}finally{for(const x of clips){x.data='';x.expected=''}}report('network_guard',externalRequests===0&&nonGetRequests===0&&browserErrors===0,{externalRequests,nonGetRequests,browserErrors});if(fail)process.exitCode=1})().catch(()=>{report('proof',false,{errorCode:'setup'});process.exitCode=1}).finally(()=>server?.close());
