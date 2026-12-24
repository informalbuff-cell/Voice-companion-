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

async function actualTurn(fixture,expected,index){let h;const t=performance.now();try{h=await browserPage('ordinary-beta/',fixture.file);const p=h.page;await p.setInputFiles('#asr-file',shruti);await p.setInputFiles('#llm-file',model);await p.setInputFiles('#tts-files',ttsFiles);if(!await p.locator('#load').isDisabled())throw Error('consent_required');await p.check('#consent');await p.click('#load');await p.waitForFunction(()=>document.querySelector('#status').dataset.state==='model_ready',{},{timeout:220000});const loadMs=round(performance.now()-t);await p.selectOption('#voice',index%2?'male':'female');await p.click('#start');await p.waitForFunction(()=>document.querySelector('#status').dataset.state==='listening',{},{timeout:15000});await p.waitForTimeout(fixture.durationMs+100);await p.click('#finish');await p.waitForFunction(()=>document.querySelector('#status').dataset.state!=='recognizing',{},{timeout:65000});const gate=await p.locator('#status').getAttribute('data-state');if(gate!=='confirm'){report('actual_turn',false,{index,stageCode:gate,loadMs});return}let checked=await p.evaluate(async exp=>{const {classify}=await import('./policy.mjs');const text=document.querySelector('#heard').textContent;let q=classify(text);let desired=classify(exp);return {intentMatch:q.intent===desired.intent,nativeMatch:q.native===desired.native,latinInput:q.mixed}},expected);if(!checked.intentMatch||!checked.nativeMatch){report('actual_turn',false,{index,stageCode:'recognition_mismatch',...checked});await p.click('#retry');return}if(index===0){const noReply=(await p.locator('#reply').textContent())==='No response.';await p.click('#retry');const retryReady=await p.locator('#start').isEnabled(),heardCleared=(await p.locator('#heard').textContent())==='No recognized text.';report('reject_recovery',noReply&&retryReady&&heardCleared,{noReply,retryReady,heardCleared});await p.click('#start');await p.waitForFunction(()=>document.querySelector('#status').dataset.state==='listening',{},{timeout:15000});await p.waitForTimeout(fixture.durationMs+100);await p.click('#finish');await p.waitForFunction(()=>document.querySelector('#status').dataset.state!=='recognizing',{},{timeout:65000});const secondGate=await p.locator('#status').getAttribute('data-state');if(secondGate!=='confirm'){report('actual_turn',false,{index,stageCode:'second_capture_'+secondGate});return}}
const confirmAt=performance.now();await p.click('#confirm');await p.waitForFunction(()=>['complete','reply_gate','reply_off_topic','reply_incomplete','reply_unsafe','reply_length','reply_script','reply_structure','reply_empty','generation_failed','invalid_pcm'].includes(document.querySelector('#status').dataset.state),{},{timeout:150000});const state=await p.locator('#status').getAttribute('data-state');if(state!=='complete'){report('actual_turn',false,{index,stageCode:state,loadMs,...checked});return}const m=JSON.parse(await p.locator('#timing').getAttribute('data-metrics'));const native=await p.evaluate(()=>/^[\u0c00-\u0c7f .!?।,]+$/u.test(document.querySelector('#reply').textContent));const feedback=await p.locator('#feedback').isEnabled();const pass=native&&feedback&&m.intent&&Number.isFinite(m.confirmToAudioMs)&&Number.isFinite(m.asrMs);report('actual_turn',pass,{index,loadMs,asrMs:m.asrMs,llmFirstTokenMs:m.llmFirstTokenMs,llmTotalMs:m.llmTotalMs,retryReason:m.retryReason,confirmToAudioMs:m.confirmToAudioMs,confirmToCompleteMs:round(performance.now()-confirmAt),native,feedback,...checked});await p.uncheck('#consent');const cleared=(await p.locator('#heard').textContent())==='No recognized text.'&&(await p.locator('#reply').textContent())==='No response.'&&(await p.locator('#ready').textContent())==='Not loaded'&&await p.locator('#start').isDisabled();report('withdrawal_cleanup',cleared,{index,cleared})}catch{report('actual_turn',false,{index,stageCode:'browser_or_model_timeout',elapsedMs:round(performance.now()-t)})}finally{await h?.browser.close().catch(()=>{})}}

(async()=>{
 origin='https://informalbuff-cell.github.io';
 const crypto=await import('node:crypto');let matched=0;
 for(const f of ['beta.css','controller.mjs','index.html','page.mjs','policy.mjs','worker.mjs']){
  const local=fs.readFileSync(path.join(root,'ordinary-beta',f));const expected=crypto.createHash('sha256').update(local).digest('hex');
  const response=await fetch(origin+prefix+'ordinary-beta/'+f,{redirect:'error',cache:'no-store',signal:AbortSignal.timeout(15000)});
  if(!response.ok)throw Error('deployed_route_missing');
  const raw=Buffer.from(await response.arrayBuffer());const actual=crypto.createHash('sha256').update(raw).digest('hex');if(actual===expected)matched++;
 }
 report('public_deployed_file_integrity',matched===6,{matched,expected:6});if(matched!==6)return;
 const input='నాకు కొత్త పుస్తకం చదవాలని ఉంది';const a=await ttsProof(input,'public_synthetic_input',{needPcm:true});
 if(!a.ok){report('public_actual_turn',false,{stageCode:'input_tts_failed'});return}
 const f=makeFakeMic(a.pcm,a.sampleRate);try{await actualTurn(f,input,1)}finally{fs.unlinkSync(f.file)}
 report('network_guard',externalRequests===0&&nonGetRequests===0&&browserErrors===0,{externalRequests,nonGetRequests,browserErrors});
})().catch(()=>report('public_deployed_proof',false,{stageCode:'https_route_or_setup_failed'})).finally(()=>{if(fail)process.exitCode=1});
