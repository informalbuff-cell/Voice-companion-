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
 const rel=decodeURIComponent(url.pathname.slice(prefix.length)),special=rel==='__proof/ordinary-proof-worker.mjs';let f=special?path.resolve('tests/ordinary-proof-worker.mjs'):path.resolve(root,rel);if(!special&&!f.startsWith(root+path.sep)&&f!==root){res.writeHead(403);res.end();return}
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

async function confidenceProof(fixture){let h;try{h=await browserPage('asr/',fixture.file);const p=h.page;await p.evaluate(()=>{const W=window.Worker;window.__final=null;window.Worker=class extends W{constructor(...args){super(...args);this.addEventListener('message',({data:m})=>{if(m?.type==='final')window.__final=m})}}});await p.setInputFiles('#model',shruti);await p.click('#load');await waitText(p,'#model-status','verified and ready',55000);await p.check('#consent');await p.click('#start');await waitText(p,'#status','Listening',15000);await p.waitForTimeout(fixture.durationMs+200);await p.click('#stop');await waitText(p,'#status','recognition finished',45000);let r=await p.evaluate(async()=>{const e=window.__final,{ordinaryAsr}=await import('../conversation/ordinary.mjs');let ok=false,code=null;try{ok=ordinaryAsr(e)==='నాకు పని ఉంది'}catch(err){code=/^(asr_[a-z_]+|ordinary_[a-z_]+)$/.test(err.message)?err.message:'unknown'}let words=e?.words||[],probs=words.map(x=>x.probability).filter(Number.isFinite);window.__final=null;return{ok,code,languageTe:e?.language==='te',wordCount:words.length,meanProbability:probs.length?Math.round(1000*probs.reduce((a,b)=>a+b,0)/probs.length)/1000:null,minProbability:probs.length?Math.min(...probs):null}});report('ordinary_asr_confidence',r.ok,r);await p.click('#reset')}catch{report('ordinary_asr_confidence',false,{errorCode:'asr_or_ui_failed'})}finally{await h?.browser.close().catch(()=>{})}}
async function ordinaryProof(){let h;try{h=await browserPage('unified/');const p=h.page;await p.setInputFiles('#llm-file',model);await p.setInputFiles('#tts-files',ttsFiles);await p.check('#consent');const results=await p.evaluate(async()=>{const {TtsClient}=await import('./tts-client.mjs'),{OrdinaryStream}=await import('./ordinary-stream.mjs'),{PcmPlayback}=await import('./playback.mjs');const w=new Worker(new URL('../__proof/ordinary-proof-worker.mjs',location.href),{type:'module'}),tts=new TtsClient(),pb=new PcmPlayback(()=>new AudioContext());let seq=0,rows=[];const call=(type,data,timeout,onSentence=()=>{})=>new Promise((resolve,reject)=>{const id=++seq,timer=setTimeout(()=>{w.terminate();reject(Error('timeout'))},timeout);w.onmessage=({data:m})=>{if(m.id!==id)return;if(m.type==='sentence'){try{onSentence(m)}catch(e){clearTimeout(timer);reject(Error('sentence_rejected'))}return}clearTimeout(timer);m.ok?resolve(m.result):reject(Error(m.error))};w.onerror=()=>{clearTimeout(timer);reject(Error('worker_error'))};w.postMessage({id,type,...data})});
try{let started=performance.now();await call('load',{file:document.querySelector('#llm-file').files[0]},180000);const llmLoadMs=Math.round(performance.now()-started);started=performance.now();await tts.load([...document.querySelector('#tts-files').files],'te');const ttsLoadMs=Math.round(performance.now()-started);
for(let index=0;index<6;index++){let active=true,scheduled=0,q;const start=performance.now();try{await pb.prepare();q=new OrdinaryStream({current:()=>active,tts,playback:pb,voice:index%2?'male':'female',onScheduled:()=>scheduled++,onFailure:()=>{active=false}});const r=await call('ordinary',{index},45000,m=>q.ingest(m));const complete=await q.finish(r);rows.push({index,pass:true,native:true,firstTokenMs:r.firstTokenMs,llmTotalMs:r.totalMs,firstPcmMs:Math.round(complete.firstPcm-start),firstScheduledMs:Math.round(complete.firstScheduled-start),totalMs:Math.round(performance.now()-start),sentences:r.sentences,scheduled});}catch(e){active=false;q?.cancel();const code=String(e?.message||'');rows.push({index,pass:false,errorCode:/^(ordinary_[a-z_]+|sentence_[a-z_]+|incomplete_sentence|stream_cancelled|incomplete_playback|worker_error|timeout|model_or_runtime_failure)$/.test(code)?code:'other',scheduled})}}
return{rows,llmLoadMs,ttsLoadMs}}finally{w.terminate();tts.dispose();pb.cancel()}});for(const r of results.rows)emit({stage:'ordinary_sample',...r});report('ordinary_chain',results.rows.length===6&&results.rows.every(x=>x.pass),{tested:results.rows.length,passed:results.rows.filter(x=>x.pass).length,llmLoadMs:results.llmLoadMs,ttsLoadMs:results.ttsLoadMs});}catch{report('ordinary_chain',false,{errorCode:'ordinary_setup_failed'})}finally{await h?.browser.close().catch(()=>{})}}
(async()=>{await serverStart();const first=await ttsProof('నాకు పని ఉంది','ordinary_asr_synthetic',{needPcm:true});if(first.ok){const f=makeFakeMic(first.pcm,first.sampleRate);await confidenceProof(f);fs.unlinkSync(f.file)}else report('ordinary_asr_confidence',false,{errorCode:'no_synthetic_audio'});await ordinaryProof();report('network_guard',externalRequests===0&&nonGetRequests===0,{externalRequests,nonGetRequests,browserErrors});if(fail)process.exitCode=1})().catch(()=>{report('proof',false,{errorCode:'setup'});process.exitCode=1}).finally(()=>server?.close());
