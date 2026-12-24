// One-time browser proof. Actual public pinned models, synthetic fixed phrase only.
// Never log model replies, ASR transcripts, audio samples, local paths or raw browser errors.
import os from 'node:os';import{execFileSync}from'node:child_process';import http from 'node:http';import fs from 'node:fs';import path from 'node:path';import{createRequire}from'node:module';import{fileURLToPath}from'node:url';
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
 const rel=decodeURIComponent(url.pathname.slice(prefix.length)),special=rel==='ordinary-overlap-beta/__proof-seeded-tts-worker.mjs';let f=special?path.resolve('tests/ordinary-overlap-seeded-tts-worker.mjs'):path.resolve(root,rel);if(!special&&!f.startsWith(root+path.sep)&&f!==root){res.writeHead(403);res.end();return}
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


function sampleBrowserResources(){
 let peakPss=null,peakRss=null,samples=0,pssSamples=0,rssSamples=0,last=null,cpuIntervals=0,cpuSeconds=0,wallSeconds=0,peakCpu=null,clk;
 try{clk=Number(execFileSync('getconf',['CLK_TCK'],{encoding:'utf8'}).trim())}catch{clk=null}
 const read=f=>{try{return fs.readFileSync(f,'utf8')}catch{return ''}};
 function tick(){try{const proc=new Map();for(const n of fs.readdirSync('/proc').filter(x=>/^\d+$/.test(x))){const st=read('/proc/'+n+'/stat'),i=st.lastIndexOf(')');if(i<0)continue;const a=st.slice(i+2).trim().split(/ +/);proc.set(Number(n),{pid:Number(n),ppid:Number(a[1]),cpu:Number(a[11])+Number(a[12]),comm:st.slice(st.indexOf('(')+1,i)})}const descendants=new Set([process.pid]);for(let n=0;n<12;n++)for(const v of proc.values())if(descendants.has(v.ppid))descendants.add(v.pid);const browsers=[...proc.values()].filter(v=>descendants.has(v.pid)&&/chrome|chromium|headless/i.test(v.comm));if(!browsers.length)return;let pss=0,rss=0,pc=0,rc=0;const c=new Map();for(const v of browsers){const sm=read('/proc/'+v.pid+'/smaps_rollup').match(/^Pss:\s+(\d+) kB$/m),st=read('/proc/'+v.pid+'/status').match(/^VmRSS:\s+(\d+) kB$/m);if(sm){pss+=Number(sm[1]);pc++}if(st){rss+=Number(st[1]);rc++}if(Number.isFinite(v.cpu))c.set(v.pid,v.cpu)}samples++;if(pc===browsers.length){pssSamples++;peakPss=Math.max(peakPss||0,round(pss/1024))}if(rc===browsers.length){rssSamples++;peakRss=Math.max(peakRss||0,round(rss/1024))}const now=performance.now();if(clk>0&&last&&c.size===last.c.size&&[...c.keys()].every(id=>last.c.has(id))){const dt=(now-last.now)/1000,d=[...c].reduce((s,[id,v])=>s+Math.max(0,v-last.c.get(id))/clk,0);if(dt>.1&&dt<5){cpuIntervals++;cpuSeconds+=d;wallSeconds+=dt;peakCpu=Math.max(peakCpu||0,Math.round(d/dt*100)/100)}}last={c,now}}catch{}}
 const timer=setInterval(tick,500);return()=>{clearInterval(timer);return{availableParallelism:os.availableParallelism(),hostRamMiB:round(os.totalmem()/1048576),samples,pssSamples,rssSamples,peakAggregateBrowserPssMiB:peakPss,peakAggregateBrowserRssMiB:peakRss,aggregateCpuIntervals:cpuIntervals,peakObservedBrowserCpuCoreEquiv:peakCpu,averageObservedBrowserCpuCoreEquiv:wallSeconds>0?Math.round(cpuSeconds/wallSeconds*100)/100:null}}
}
async function warmProof(clips){
 let h;const t=performance.now(),stopSampling=sampleBrowserResources();
 try{
 const ctx=await chromium.launchPersistentContext(path.join(temp,'ordinary-overlap-persistent-profile'),{headless:true,timeout:30000,viewport:{width:390,height:844},serviceWorkers:'allow'});h={browser:ctx};await ctx.route('**/*',r=>{const q=r.request();if(!q.url().startsWith(origin+prefix)){externalRequests++;return r.abort()}if(q.method()!=='GET'){nonGetRequests++;return r.abort()}return r.continue()});const p=ctx.pages()[0]||await ctx.newPage();p.on('pageerror',()=>browserErrors++);ctx.on('request',q=>{if(!q.url().startsWith(origin+prefix)&&!q.url().startsWith('blob:'))externalRequests++;if(q.method()!=='GET')nonGetRequests++});await p.goto(origin+prefix+'ordinary-overlap-beta/',{waitUntil:'domcontentloaded',timeout:30000});const layout=await p.evaluate(()=>({width:innerWidth,scrollWidth:document.documentElement.scrollWidth,buttons:[...document.querySelectorAll('button')].every(b=>b.getBoundingClientRect().height>=44)}));report('mobile_layout',layout.scrollWidth<=layout.width&&layout.buttons,layout);
 await p.waitForFunction(()=>document.querySelector('#isolation-state').textContent.includes('Isolation off'),{},{timeout:20000});
 const before=await p.evaluate(()=>({isolated:crossOriginIsolated,controller:!!navigator.serviceWorker.controller,consent:document.querySelector('#consent').checked,enableDisabled:document.querySelector('#enable').disabled,loadDisabled:document.querySelector('#load-prepared').disabled}));report('explicit_isolation_consent',!before.isolated&&!before.controller&&!before.consent&&before.enableDisabled&&before.loadDisabled,before);
 await p.check('#consent');await p.click('#enable');await p.waitForFunction(()=>!document.querySelector('#reload').disabled,{},{timeout:20000});await p.click('#reload');await p.waitForFunction(()=>crossOriginIsolated&&!!navigator.serviceWorker.controller&&document.querySelector('#isolation-state').textContent.includes('Isolated route ready'),{},{timeout:25000});
 const iso=await p.evaluate(async()=>({isolated:crossOriginIsolated,sab:typeof SharedArrayBuffer==='function',controllers:(await navigator.serviceWorker.getRegistrations()).map(x=>new URL(x.scope).pathname),cacheCount:(await caches.keys()).length,consent:document.querySelector('#consent').checked}));report('isolated_exact_scope',iso.isolated&&iso.sab&&iso.controllers.length===1&&iso.controllers[0].endsWith('/ordinary-overlap-beta/')&&iso.cacheCount===0&&!iso.consent,{isolated:iso.isolated,sab:iso.sab,scopeCount:iso.controllers.length,ownScope:iso.controllers[0]?.endsWith('/ordinary-overlap-beta/')===true,cacheCount:iso.cacheCount,consent:iso.consent});
 for(const sibling of ['ordinary-beta/','thread-lab/']){const sub=await ctx.newPage();await sub.goto(origin+prefix+sibling);const safe=await sub.evaluate(()=>!crossOriginIsolated&&!navigator.serviceWorker.controller);report('sibling_scope_unaffected',safe,{safe});await sub.close()}
 await p.bringToFront();

 await p.setInputFiles('#asr-file',shruti);await p.setInputFiles('#llm-file',model);await p.setInputFiles('#tts-files',ttsFiles);
 await p.check('#consent');await p.check('#overlap-opt');
 await p.evaluate(()=>{const W=window.Worker,C=AudioBufferSourceNode.prototype.start;window.__proofCounts={ordinary:0,finals:0,negativeMatch:false,selectedPath:false,threadRequested:false,workerIsolated:false,asrIsolated:false,terminal:true,preSynthRequests:0,preSynthAudio:0,earlyAudioStarts:0};window.__proofParity=null;window.__proofCancelPending=null;window.__proofHeldPcm=null;window.__proofCancelPhase=null;
 const state=()=>document.querySelector('#status').dataset.state;
 function stopSoon(){setTimeout(()=>{window.__proofCancelPhase=state();document.querySelector('#cancel').click()},0)}
 AudioBufferSourceNode.prototype.start=function(...a){const s=state();if(s==='thinking'||(s==='synthesizing'||s==='playing')&&!window.__proofCounts.terminal)window.__proofCounts.earlyAudioStarts++;return C.apply(this,a)};
 window.Worker=class extends W{constructor(...args){super(...args);this.addEventListener('message',({data:m})=>{
  if(m?.type==='ready'&&m.workerIsolated===true)window.__proofCounts.asrIsolated=true;
  if(m?.type==='ok'&&m.result?.verified===true){window.__proofCounts.selectedPath=m.result.selectedThreadedPath===true;window.__proofCounts.threadRequested=m.result.requestedThreads===2;window.__proofCounts.workerIsolated=m.result.workerIsolated===true}
  if(m?.type==='ok'&&typeof m.result?.text==='string'&&Number.isFinite(m.result?.totalMs))window.__proofCounts.terminal=true;
  if(m?.type==='audio'&&m.pcm instanceof Float32Array&&state()==='thinking'){window.__proofCounts.preSynthAudio++;if(window.__proofCancelPending==='ready'){window.__proofCancelPending=null;window.__proofHeldPcm=m.pcm;stopSoon()}}
  if(m?.type==='final'&&typeof m.committed==='string'){window.__proofCounts.finals++;window.__proofCounts.negativeMatch=m.committed.normalize('NFC').trim().replace(/[.!?।]+$/u,'').replace(/\s+/gu,' ')==='నాకు ఆకలిగా ఉంది'}
 })}postMessage(m,...args){if(m?.type==='ordinary'){window.__proofCounts.ordinary++;window.__proofCounts.terminal=false}if(m?.type==='generate'&&state()==='thinking'){window.__proofCounts.preSynthRequests++;if(window.__proofCancelPending==='inflight'){window.__proofCancelPending=null;stopSoon()}}return super.postMessage(m,...args)}};
 });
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
 window.__proofClear=()=>{live?.stop();for(const f of frames)f.fill(0);delete window.__proofClear}
 },clips.map(x=>({data:x.data})));
 const cases=clips.slice(0,3).map(x=>x.expected),rows=[];
 for(let i=0;i<cases.length;i++){
  const expected=cases[i],ct=performance.now();await p.selectOption('#voice',i%2?'male':'female');await p.click('#start');await p.waitForFunction(()=>document.querySelector('#status').dataset.state==='listening',{},{timeout:15000});await p.waitForTimeout(clips[i].durationMs+2200);await p.click('#finish');await p.waitForFunction(()=>document.querySelector('#status').dataset.state!=='recognizing',{},{timeout:65000});
  const state=await p.locator('#status').getAttribute('data-state');if(state!=='confirm'){report('warm_turn',false,{index:i,stageCode:state});break}
  const checked=await p.evaluate(async exp=>{const {classify}=await import('./policy.mjs');const a=classify(document.querySelector('#heard').textContent),b=classify(exp);return {intentMatch:a.intent===b.intent,nativeMatch:a.native===b.native,latinInput:a.mixed}},expected);
  if(!checked.nativeMatch||!checked.intentMatch){await p.click('#retry');report('warm_turn',false,{index:i,stageCode:'recognition_mismatch',...checked});break}
  if((await p.locator('#reply').textContent())!=='No response.'){report('warm_turn',false,{index:i,stageCode:'stale_reply'});break}
  const confirmAt=performance.now();await p.click('#confirm');await p.waitForFunction(()=>['complete','reply_gate','reply_off_topic','reply_incomplete','reply_unsafe','reply_length','reply_script','reply_structure','reply_empty','generation_failed','invalid_pcm'].includes(document.querySelector('#status').dataset.state),{},{timeout:150000});
  const status=await p.locator('#status').getAttribute('data-state');if(status!=='complete'){report('warm_turn',false,{index:i,stageCode:status});break}
  const m=JSON.parse(await p.locator('#timing').getAttribute('data-metrics')),feedback=await p.locator('#feedback').isEnabled(),cleared=(await p.locator('#heard').textContent())==='No recognized text.',ready=(await p.locator('#ready').textContent())==='Ready';
  const pass=feedback&&cleared&&ready&&Number.isFinite(m.confirmToAudioMs)&&Number.isFinite(m.asrMs)&&m.wholeReplyGate===true&&m.heldPcmCleared===true;await p.evaluate(()=>{const m=JSON.parse(document.querySelector('#timing').dataset.metrics);if(m.preSynthesisUsed&&!window.__proofParity)window.__proofParity={text:document.querySelector('#reply').textContent,intent:m.intent,voice:document.querySelector('#voice').value}});
  const row={index:i,pass,asrMs:m.asrMs,llmFirstTokenMs:m.llmFirstTokenMs,llmTotalMs:m.llmTotalMs,confirmToAudioMs:m.confirmToAudioMs,confirmToCompleteMs:round(performance.now()-confirmAt),retryReason:m.retryReason,preSynthesisUsed:m.preSynthesisUsed,preSynthesisStarted:m.preSynthesisStarted,preSynthesisReason:m.preSynthesisReason,canonicalChunks:m.canonicalChunks,ttsAfterWholeReplyMs:m.ttsAfterWholeReplyMs,wholeReplyGate:m.wholeReplyGate,heldPcmCleared:m.heldPcmCleared,cleared,ready,feedback,...checked};rows.push(row);report('warm_turn',pass,row);if(i===0){await p.selectOption('#clarity','4');await p.selectOption('#naturalness','5');const [download]=await Promise.all([p.waitForEvent('download',{timeout:12000}),p.click('#feedback')]);const f=await download.path(),raw=JSON.parse(fs.readFileSync(f,'utf8'));const allowed=Object.keys(raw).sort().join(',')==='clarity,latencyBand,naturalness,replyLanguage,schema'&&raw.clarity===4&&raw.naturalness===5&&raw.replyLanguage==='te';report('feedback_download_privacy',allowed,{allowed,fieldCount:Object.keys(raw).length});await download.delete()}
 }
 report('warm_same_page_chain',rows.length===cases.length&&rows.every(x=>x.pass),{tested:rows.length,passed:rows.filter(x=>x.pass).length,loadMs,distinct:cases.length,modelsReused:rows.every(x=>x.ready)});
 
 if(rows.length===cases.length&&rows.every(x=>x.pass)){
  const before=await p.evaluate(()=>window.__proofCounts.ordinary);
  await p.click('#start');await p.waitForFunction(()=>document.querySelector('#status').dataset.state==='listening',{},{timeout:15000});await p.waitForTimeout(clips[3].durationMs+2200);await p.click('#finish');await p.waitForFunction(()=>document.querySelector('#status').dataset.state!=='recognizing',{},{timeout:65000});
  const negative=await p.evaluate(()=>({state:document.querySelector('#status').dataset.state,negativeMatch:window.__proofCounts.negativeMatch,ordinary:window.__proofCounts.ordinary,noReply:document.querySelector('#reply').textContent==='No response.',ready:!document.querySelector('#start').disabled}));
  report('actual_unapproved_topic_refusal',negative.state==='out_of_scope'&&negative.negativeMatch&&negative.ordinary===before&&negative.noReply&&negative.ready,{...negative,noModelCall:negative.ordinary===before});
  async function cancelTurn(index,phase){
    await p.click('#start');await p.waitForFunction(()=>document.querySelector('#status').dataset.state==='listening',{},{timeout:15000});await p.waitForTimeout(clips[index].durationMs+2200);await p.click('#finish');await p.waitForFunction(()=>document.querySelector('#status').dataset.state!=='recognizing',{},{timeout:65000});
    const s=await p.locator('#status').getAttribute('data-state');if(s!=='confirm'){report('cancel_actual_'+phase,false,{stageCode:s});return false}
    const match=await p.evaluate(async exp=>{const {classify}=await import('./policy.mjs');return classify(document.querySelector('#heard').textContent).native===classify(exp).native},clips[index].expected);
    if(!match){await p.click('#retry');report('cancel_actual_'+phase,false,{stageCode:'recognition_mismatch'});return false}
    await p.click('#confirm');await p.waitForFunction(phase=>document.querySelector('#status').dataset.state===phase,phase,{timeout:150000});await p.click('#cancel');await p.waitForTimeout(1500);
    const stopped=(await p.locator('#status').getAttribute('data-state'))==='cancelled'&&(await p.locator('#reply').textContent())==='No response.'&&(await p.locator('#heard').textContent())==='No recognized text.'&&(await p.locator('#ready').textContent())==='Not loaded';report('cancel_actual_'+phase,stopped,{stopped,noStaleReply:stopped});return stopped;
  }
  // Explicit user rejection of actual recognized words: no model invocation.
  await p.click('#start');await p.waitForFunction(()=>document.querySelector('#status').dataset.state==='listening',{},{timeout:15000});await p.waitForTimeout(clips[4].durationMs+2200);await p.click('#finish');await p.waitForFunction(()=>document.querySelector('#status').dataset.state!=='recognizing',{},{timeout:65000});
  const retryBefore=await p.evaluate(()=>window.__proofCounts.ordinary);if((await p.locator('#status').getAttribute('data-state'))==='confirm'){await p.click('#retry');const retry=await p.evaluate(()=>({state:document.querySelector('#status').dataset.state,noReply:document.querySelector('#reply').textContent==='No response.',ordinary:window.__proofCounts.ordinary,ready:!document.querySelector('#start').disabled}));report('actual_retry_without_inference',retry.state==='retry_ready'&&retry.noReply&&retry.ordinary===retryBefore&&retry.ready,{noModelCall:retry.ordinary===retryBefore,ready:retry.ready})}else report('actual_retry_without_inference',false,{stageCode:'recognition_not_confirmed'});
  if(await cancelTurn(5,'playing')){
    const t=performance.now();await p.click('#load-prepared');await p.waitForFunction(()=>document.querySelector('#status').dataset.state==='model_ready',{},{timeout:300000});report('reprepare_after_cancel',true,{loadMs:round(performance.now()-t)});
    async function pendingStop(index,kind){
      await p.click('#start');await p.waitForFunction(()=>document.querySelector('#status').dataset.state==='listening',{},{timeout:15000});await p.waitForTimeout(clips[index].durationMs+2200);await p.click('#finish');await p.waitForFunction(()=>document.querySelector('#status').dataset.state!=='recognizing',{},{timeout:65000});if((await p.locator('#status').getAttribute('data-state'))!=='confirm')return {observed:false,cleared:false,kind};
      const exact=await p.evaluate(async exp=>{const{classify}=await import('./policy.mjs');return classify(document.querySelector('#heard').textContent).native===classify(exp).native},clips[index].expected);if(!exact){await p.click('#retry');return{observed:false,cleared:false,kind}}
      await p.evaluate(kind=>{window.__proofCancelPending=kind;window.__proofCancelPhase=null;window.__proofHeldPcm=null},kind);await p.click('#confirm');await p.waitForFunction(()=>['cancelled','complete','generation_failed','reply_gate','reply_off_topic','reply_incomplete','reply_unsafe','reply_script','reply_length','reply_structure','reply_empty'].includes(document.querySelector('#status').dataset.state),{},{timeout:150000});await p.waitForTimeout(1000);
      return p.evaluate(kind=>{const stopped=document.querySelector('#status').dataset.state==='cancelled',cleared=stopped&&document.querySelector('#reply').textContent==='No response.'&&document.querySelector('#heard').textContent==='No recognized text.'&&document.querySelector('#ready').textContent==='Not loaded';const held=window.__proofHeldPcm,heldErased=kind==='ready'?held instanceof Float32Array&&held.every(x=>x===0):null;held?.fill?.(0);window.__proofHeldPcm=null;window.__proofCancelPending=null;return{kind,observed:stopped,cleared,heldErased,cancelPhase:window.__proofCancelPhase}},kind)
    }
    let result=await pendingStop(6,'ready');report('pending_ready_attempt',!result.observed||result.cleared&&result.heldErased&&['thinking','synthesizing'].includes(result.cancelPhase),result);
    if(!result.observed){result=await pendingStop(7,'inflight');report('pending_inflight_attempt',result.observed&&result.cleared&&['thinking','synthesizing'].includes(result.cancelPhase),result)}report('actual_pending_pcm_stop',result.observed&&result.cleared&&['thinking','synthesizing'].includes(result.cancelPhase)&&(result.kind==='inflight'||result.heldErased),result)
  }
 }
 await p.evaluate(()=>window.__proofClear?.());
 const runtimeCounts=await p.evaluate(()=>({preSynthRequests:window.__proofCounts.preSynthRequests,preSynthAudio:window.__proofCounts.preSynthAudio,earlyAudioStarts:window.__proofCounts.earlyAudioStarts}));report('terminal_playback_gate',runtimeCounts.earlyAudioStarts===0,runtimeCounts);
 // Actual deterministic parity on a response already generated through the real synthetic-mic UI.
 // Production UI remains unseeded; this test worker alone receives an explicit seed, no playback.
 const parity=await p.evaluate(async()=>{const data=window.__proofParity;if(!data)return{observed:false,exact:false};window.__proofParity=null;let w=null,baseline=null,out=null,c=null,seq=0;try{
  const{verifiedCached}=await import('../prep/core.mjs'),{nativeChunks}=await import('../tts/indic-tiny-local.mjs'),{validateReply}=await import('./policy.mjs'),{FirstChunkOverlap,validPcm}=await import('./overlap.mjs');const files=[];for(const name of ['config.json','onnx_manifest.json','text_encoder.onnx','flow_decoder.onnx','vocoder.onnx'])files.push(await verifiedCached(name));if(files.some(x=>!x))throw Error('model_files');const cfg=JSON.parse(await files[0].text()),split=text=>nativeChunks(text,cfg).map(x=>x.text),chunks=split(data.text);if(chunks.length!==2||chunks.some(s=>validateReply(s,data.intent)!==s))throw Error('chunk_gate');
  w=new Worker(new URL('./__proof-seeded-tts-worker.mjs',location.href),{type:'module'});await new Promise((resolve,reject)=>{const t=setTimeout(()=>reject(Error('boot')),15000);w.onmessage=({data:m})=>{if(m?.type!=='boot')return;clearTimeout(t);m.ready&&m.isolated&&m.sab?resolve():reject(Error('boot'))};w.onerror=()=>{clearTimeout(t);reject(Error('worker'))}});
  const req=(type,args,timeout)=>new Promise((resolve,reject)=>{const id=++seq,t=setTimeout(()=>reject(Error('timeout')),timeout);w.onmessage=({data:m})=>{if(m.id!==id||m.type==='status')return;clearTimeout(t);['loaded','audio'].includes(m.type)?resolve(m):reject(Error('worker'))};w.onerror=()=>{clearTimeout(t);reject(Error('worker'))};w.postMessage({id,type,...args})});
  await req('load',{language:'te',files},120000);const seed=98765,generate=(text,seed)=>req('generate',{text,voice:data.voice,seed},45000);baseline=await generate(data.text,seed);c=new FirstChunkOverlap({enabled:true,generate,split,validate:validateReply,seed,pauseSamples:Math.round(cfg.synthesis.sentence_pause_s*24000),stop:()=>w?.terminate()});if(!c.offer({attempt:0,sentence:chunks[0],intent:data.intent}))throw Error('offer');out=await c.finish(data.text,data.intent,0);const exact=out.used&&validPcm(baseline)&&validPcm(out)&&baseline.pcm.length===out.pcm.length&&baseline.pcm.every((x,i)=>Object.is(x,out.pcm[i]));return{observed:true,used:out.used,exact,samples:out.pcm.length,pauseSamples:Math.round(cfg.synthesis.sentence_pause_s*24000)}
 }catch{return{observed:true,exact:false}}finally{baseline?.pcm?.fill?.(0);out?.pcm?.fill?.(0);c?.invalidate();w?.terminate();data.text=''}});
 report('integrated_actual_reply_seeded_pcm_parity',parity.observed&&parity.used&&parity.exact,parity);
 for(let i=0;i<20&&p.workers().length;i++)await p.waitForTimeout(250);report('integrated_workers_released',p.workers().length===0,{directWorkers:p.workers().length});
 await p.uncheck('#consent');const cleared=(await p.locator('#heard').textContent())==='No recognized text.'&&(await p.locator('#reply').textContent())==='No response.'&&(await p.locator('#ready').textContent())==='Not loaded'&&await p.locator('#start').isDisabled();report('withdrawal_cleanup',cleared,{cleared});
 const removed=await p.evaluate(async()=>{const r=await navigator.storage.getDirectory();await r.removeEntry('voice-lab-models-v1',{recursive:true}).catch(e=>{if(e.name!=='NotFoundError')throw e});try{await r.getDirectoryHandle('voice-lab-models-v1');return false}catch(e){return e.name==='NotFoundError'}});report('ephemeral_prepared_cache_cleanup',removed,{removed});await p.click('#revoke');await p.waitForFunction(()=>!crossOriginIsolated&&!navigator.serviceWorker.controller&&document.querySelector('#isolation-state').textContent.includes('Isolation off'),{},{timeout:25000});const revoked=await p.evaluate(async()=>({isolated:crossOriginIsolated,controller:!!navigator.serviceWorker.controller,registrations:(await navigator.serviceWorker.getRegistrations()).length,cacheCount:(await caches.keys()).length}));report('scope_revoke_cleanup',!revoked.isolated&&!revoked.controller&&revoked.registrations===0&&revoked.cacheCount===0,revoked)
 }catch{report('warm_same_page_chain',false,{stageCode:'browser_or_model_timeout',elapsedMs:round(performance.now()-t)})}finally{report('browser_resource_sample',true,stopSampling());await h?.browser.close().catch(()=>{})}
}
(async()=>{await serverStart();const cases=['నిన్న చాలా పని చేశాను','నాకు కొత్త పుస్తకం చదవాలని ఉంది','నాకు సంగీతం వినాలని ఉంది','నాకు ఆకలిగా ఉంది','నాకు కొత్త పుస్తకం చదవాలని ఉంది','నిన్న చాలా పని చేశాను','నాకు కొత్త పుస్తకం చదవాలని ఉంది','నాకు కొత్త పుస్తకం చదవాలని ఉంది'];const clips=[],generated=new Map();try{for(let i=0;i<cases.length;i++){if(generated.has(cases[i])){clips.push({...generated.get(cases[i])});continue}const a=await ttsProof(cases[i],'synthetic_input_'+i,{needPcm:true});if(!a.ok){report('warm_same_page_chain',false,{stageCode:'input_tts_failed'});return}const b=Buffer.from(a.pcm.buffer,a.pcm.byteOffset,a.pcm.byteLength),clip={expected:cases[i],data:b.toString('base64'),durationMs:Math.round(a.pcm.length/24)};clips.push(clip);generated.set(cases[i],clip);a.pcm.fill(0)}await warmProof(clips)}finally{for(const x of clips){x.data='';x.expected=''}generated.clear()}report('network_guard',externalRequests===0&&nonGetRequests===0&&browserErrors===0,{externalRequests,nonGetRequests,browserErrors});if(fail)process.exitCode=1})().catch(()=>{report('proof',false,{errorCode:'setup'});process.exitCode=1}).finally(()=>server?.close());
