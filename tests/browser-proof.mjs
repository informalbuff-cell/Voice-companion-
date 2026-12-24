// One-time browser proof. Actual public pinned models, synthetic fixed phrase only.
// Never log model replies, ASR transcripts, audio samples, local paths or raw browser errors.
import http from 'node:http';import fs from 'node:fs';import path from 'node:path';import{createRequire}from'node:module';import{fileURLToPath}from'node:url';
import{FIXTURES,fixtureText}from'../docs/conversation/core.mjs';import{TEST_PHRASES}from'../docs/unified/core.mjs';
const root=path.resolve('docs'),prefix='/Voice-companion-/',temp=path.resolve(process.env.VOICE_PROOF_TEMP||'');
if(!process.env.VOICE_PROOF_TEMP)throw Error('Missing isolated proof directory');
const require=createRequire(path.join(temp,'package.json')), {chromium}=require('playwright');
let phrase=FIXTURES.te[1];const model=path.join(temp,'models/dhir.gguf'),shruti=path.join(temp,'models/shruti-telugu.cact'),ttsFiles=['config.json','onnx_manifest.json','text_encoder.onnx','flow_decoder.onnx','vocoder.onnx'].map(f=>path.join(temp,'models/tts',f));
const mime={'.html':'text/html; charset=utf-8','.mjs':'text/javascript; charset=utf-8','.js':'text/javascript; charset=utf-8','.css':'text/css','.wasm':'application/wasm','.json':'application/json','.txt':'text/plain; charset=utf-8'};
let server,origin,fail=false,externalRequests=0,nonGetRequests=0,browserErrors=0;
const round=x=>Math.round(x),wait=ms=>new Promise(r=>setTimeout(r,ms)),emit=x=>console.log(JSON.stringify(x));
function report(stage,pass,metrics={}){emit({stage,pass:!!pass,...metrics});if(!pass)fail=true;}
function serverStart(){return new Promise((resolve,reject)=>{server=http.createServer((req,res)=>{
 try{const url=new URL(req.url,'http://localhost');if(req.method!=='GET'||!url.pathname.startsWith(prefix)){res.writeHead(404);res.end();return}
 let f=path.resolve(root,decodeURIComponent(url.pathname.slice(prefix.length)));if(!f.startsWith(root+path.sep)&&f!==root){res.writeHead(403);res.end();return}
 if(fs.existsSync(f)&&fs.statSync(f).isDirectory())f=path.join(f,'index.html');
 if(!fs.existsSync(f)||!fs.statSync(f).isFile()){res.writeHead(404);res.end();return}
 res.writeHead(200,{'Content-Type':mime[path.extname(f)]||'application/octet-stream','Cache-Control':'no-store'});fs.createReadStream(f).pipe(res)
 }catch{res.writeHead(400);res.end()}});server.on('error',reject);server.listen(0,'127.0.0.1',()=>{origin='http://127.0.0.1:'+server.address().port;resolve()})})}
async function browserPage(route,fixture){
 let browser;
 try{
  const args=fixture?['--use-fake-device-for-media-stream','--use-fake-ui-for-media-stream','--use-file-for-fake-audio-capture='+fixture+'%noloop']:['--mute-audio'];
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
 const file=path.join(temp,'synthetic-ordinary-test.wav');fs.writeFileSync(file,buf,{mode:0o600,flag:'wx'});pcm.fill(0);buf.fill(0);return{file,durationMs:round((count+2*pad)/16)}
}
async function asrProof(fixture){
 let h,t=performance.now();if(!fixture){report('asr',false,{errorCode:'no_verified_synthetic_input'});return{ok:false,match:false}}
 try{
  h=await browserPage('asr/',fixture.file);const p=h.page;
  await p.setInputFiles('#model',shruti);const load=performance.now();await p.click('#load');await waitText(p,'#model-status','verified and ready',50000);const loadMs=round(performance.now()-load);
  await p.check('#consent');await p.click('#start');await waitText(p,'#status','Listening',12000);
  await p.waitForTimeout(fixture.durationMs+200);const end=performance.now();await p.click('#stop');await waitText(p,'#status','recognition finished',45000);
  const text=await p.locator('#transcript').textContent();const recognized=typeof text==='string'&&/[\u0c00-\u0c7f]/u.test(text);let match=false;try{match=fixtureText(text,'te')===phrase}catch{}
  await p.click('#reset');const cleared=(await p.locator('#transcript').textContent())==='No transcript.';
  emit({stage:'asr_candidate',pass:recognized&&cleared,loadMs,afterSpeechMs:round(performance.now()-end),fixtureMatch:match,cleared});
  return{ok:recognized&&cleared,match};
 }catch{emit({stage:'asr_candidate',pass:false,elapsedMs:round(performance.now()-t),errorCode:'asr_worker_or_ui_failed'});return{ok:false,match:false}}
 finally{await h?.browser.close().catch(()=>{})}
}
async function llmProof(){
 let h,t=performance.now();
 try{
  h=await browserPage('conversation/');const p=h.page;
  await p.setInputFiles('#model',model);await p.check('#consent');
  if(await p.locator('#load').isDisabled()){report('llm',false,{errorCode:'browser_runtime_not_supported'});return{ok:false}}
  const load=performance.now();await p.click('#load');await waitText(p,'#status','verified and loaded',185000);const loadMs=round(performance.now()-load);
  await p.selectOption('#language','te');await p.selectOption('#fixture','1');const start=performance.now();await p.click('#run');await waitText(p,'#status','fixture completed',25000);
  const text=await p.locator('#reply').textContent(),timing=await p.locator('#timing').textContent();
  const first=Number(timing?.match(/first token: (\d+) ms/)?.[1]),total=Number(timing?.match(/full text: (\d+) ms/)?.[1]);
  const ok=typeof text==='string'&&/[\u0c00-\u0c7f]/u.test(text)&&Number.isFinite(first)&&Number.isFinite(total);
  const native=ok&&text.length<=320&&!/\p{Nd}/u.test(text)&&/^[\u0c00-\u0c7f\s.!?,"'।]+$/u.test(text);
  await p.click('#reset');const cleared=(await p.locator('#reply').textContent())==='No response.';
  report('llm',ok&&cleared,{loadMs,generationMs:round(performance.now()-start),firstTokenMs:Number.isFinite(first)?first:null,modelTotalMs:Number.isFinite(total)?total:null,nativeReply:native,cleared});
  return{ok:ok&&cleared,native,text};
 }catch{report('llm',false,{elapsedMs:round(performance.now()-t),errorCode:'llm_worker_or_ui_failed'});return{ok:false}}
 finally{await h?.browser.close().catch(()=>{})}
}
async function unifiedProof(fixture){
 let h;if(!fixture){report('unified',false,{errorCode:'no_verified_synthetic_input'});return}
 try{h=await browserPage('unified/',fixture.file);const p=h.page;await p.check('#consent');await p.setInputFiles('#asr-file',shruti);await p.setInputFiles('#llm-file',model);await p.setInputFiles('#tts-files',ttsFiles);for(const [k,ms] of [['asr',55000],['llm',185000],['tts',125000]]){await p.click('#load-'+k);await waitText(p,'#ready-'+k,'Ready',ms)}await p.selectOption('#phrase-choice',String(fixture.index));await p.click('#start');await p.waitForFunction(()=>document.querySelector('#status').dataset.state==='listening',{},{timeout:15000});await p.waitForTimeout(fixture.durationMs+200);await p.click('#finish');await p.waitForFunction(()=>['complete','fixture_mismatch','native_reply_required','asr_failed','llm_failed','tts_failed','invalid_pcm','playback_failed','mic_unavailable'].includes(document.querySelector('#status').dataset.state),{},{timeout:140000});const r=await p.evaluate(()=>({state:document.querySelector('#status').dataset.state,metrics:JSON.parse(document.querySelector('#timing').dataset.metrics||'{}')}));const m=r.metrics;report('unified',r.state==='complete',{status:r.state,asrAfterEndpointMs:m.asrAfterEndpointMs??null,llmFirstTokenMs:m.llmFirstTokenMs??null,llmCompleteMs:m.llmCompleteMs??null,ttsPcmMs:m.ttsPcmMs??null,scheduledAfterEndpointMs:m.scheduledAfterEndpointMs??null});if(r.state==='complete'){try{await p.selectOption('#voice','male');await p.click('#start');await p.waitForFunction(()=>document.querySelector('#status').dataset.state==='listening',{},{timeout:15000});await p.waitForTimeout(fixture.durationMs+200);await p.click('#finish');await p.waitForFunction(()=>['complete','fixture_mismatch','native_reply_required','asr_failed','llm_failed','tts_failed','invalid_pcm','playback_failed','mic_unavailable'].includes(document.querySelector('#status').dataset.state),{},{timeout:140000});const w=await p.evaluate(()=>({state:document.querySelector('#status').dataset.state,metrics:JSON.parse(document.querySelector('#timing').dataset.metrics||'{}')}));emit({stage:'warm_second_turn',pass:w.state==='complete',status:w.state,asrAfterEndpointMs:w.metrics.asrAfterEndpointMs??null,llmFirstTokenMs:w.metrics.llmFirstTokenMs??null,llmCompleteMs:w.metrics.llmCompleteMs??null,ttsPcmMs:w.metrics.ttsPcmMs??null,scheduledAfterEndpointMs:w.metrics.scheduledAfterEndpointMs??null})}catch{emit({stage:'warm_second_turn',pass:false,errorCode:'second_turn_unavailable'})}}await p.click('#reset');
 }catch{report('unified',false,{errorCode:'unified_browser_stage_failed'})}finally{await h?.browser.close().catch(()=>{})}
}
// Independent proof uses actual TTS→ASR fixture match→LLM→TTS native response if supported.
(async()=>{
 await serverStart();let fixture=null;
 for(const index of [1,2,0]){phrase=TEST_PHRASES[index];const first=await ttsProof(phrase,'tts_candidate_'+index,{needPcm:true});if(!first.ok)continue;const candidate=makeFakeMic(first.pcm,first.sampleRate);const confirm=await asrProof(candidate);emit({stage:'fixture_exact_'+index,pass:!!(confirm.ok&&confirm.match),fixtureIndex:index,exactMatch:confirm.match});if(confirm.ok&&confirm.match){fixture={...candidate,index};break}fs.unlinkSync(candidate.file)}
 if(fixture){await unifiedProof(fixture);fs.unlinkSync(fixture.file)}else report('unified',false,{errorCode:'no_exact_approved_fixture'});
 report('browser_network_guard',externalRequests===0&&nonGetRequests===0,{externalRequests,nonGetRequests,browserErrors});
 if(fail)process.exitCode=1;
})().catch(()=>{report('proof',false,{errorCode:'browser_or_proof_setup_failed'});process.exitCode=1}).finally(()=>server?.close());