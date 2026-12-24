// One-time browser proof. Actual public pinned models, synthetic fixed phrase only.
// Never log model replies, ASR transcripts, audio samples, local paths or raw browser errors.
import http from 'node:http';import fs from 'node:fs';import path from 'node:path';import{createRequire}from'node:module';import{fileURLToPath}from'node:url';
import{FIXTURES,fixtureText}from'../docs/conversation/core.mjs';import{AdaptiveEndpoint}from'../experiments/local-vad/adaptive-vad.mjs';import{TEST_PHRASES}from'../docs/unified/core.mjs';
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

function vadMeasurement(pcm,rate,index){const v=new AdaptiveEndpoint(),count=Math.floor(pcm.length*16000/rate),lead=4800,tail=16000,n=lead+count+tail;let lastEnergyMs=0,first=null,endpoint=null;for(let offset=0;offset+320<=n;offset+=320){const frame=new Int16Array(320);let energy=0;for(let i=0;i<320;i++){const j=offset+i-lead;if(j>=0&&j<count){const x=j*rate/16000,k=Math.floor(x),w=x-k,s=pcm[k]*(1-w)+(pcm[Math.min(k+1,pcm.length-1)]||0)*w;frame[i]=Math.round(Math.max(-1,Math.min(1,s))*32767)}energy+=(frame[i]/32768)**2}if(Math.sqrt(energy/320)>.012)lastEnergyMs=(offset+320)/16;const r=v.push(frame);first??=r.speechStartedAtMs;if(r.endpoint&&endpoint===null)endpoint=r.elapsedMs;frame.fill(0)}return{index,firstSpeechMs:first,endpointMs:endpoint,lastEnergyMs,afterLastEnergyMs:endpoint==null?null:endpoint-lastEnergyMs,notPremature:endpoint!=null&&endpoint>=lastEnergyMs,ended:!!endpoint}}
async function actualAsr(fixture,target,index,mode){let h;try{h=await browserPage('asr/',fixture.file);const p=h.page;await p.evaluate(()=>{const W=window.Worker;window.__trace={events:[],start:0,stop:0};window.Worker=class extends W{constructor(...args){super(...args);this.addEventListener('message',({data:m})=>{if(m?.type==='partial'||m?.type==='final'){window.__trace.events.push({type:m.type,time:performance.now(),hasText:!!(m.committed?.trim()||m.pending?.trim()),workerMs:Number.isFinite(m.ms)?m.ms:null,received:Number.isFinite(m.received)?m.received:null,languageTe:m.language==='te'})}})}}});await p.setInputFiles('#model',shruti);const t=performance.now();await p.click('#load');await waitText(p,'#model-status','verified and ready',55000);const loadMs=round(performance.now()-t);await p.check('#consent');if(mode==='stream')await p.check('#stream');await p.evaluate(()=>window.__trace.start=performance.now());await p.click('#start');await waitText(p,'#status','Listening',15000);await p.waitForTimeout(fixture.durationMs+200);const after=performance.now();await p.evaluate(()=>window.__trace.stop=performance.now());await p.click('#stop');await waitText(p,'#status','recognition finished',45000);const afterFinishMs=round(performance.now()-after);const txt=await p.locator('#transcript').textContent();let exact=false;try{exact=fixtureText(txt,'te')===target}catch{}const q=await p.evaluate(()=>window.__trace);const partial=q.events.filter(x=>x.type==='partial'),meaning=partial.find(x=>x.hasText),final=q.events.find(x=>x.type==='final');let last=0,maxRtf=0,rtfCount=0;for(const e of partial){if(e.received!=null&&e.received>last&&e.workerMs!=null){maxRtf=Math.max(maxRtf,e.workerMs/((e.received-last)*1000));rtfCount++;last=e.received}}await p.click('#reset');return{index,mode,pass:exact,exact,loadMs,afterFinishMs,firstMeaningfulPartialMs:meaning?round(meaning.time-q.start):null,partialBeforeFinish:!!meaning&&meaning.time<q.stop,partialCount:partial.length,maxChunkRtf:rtfCount?Math.round(maxRtf*1000)/1000:null,finalNative:!!final?.languageTe}}catch{return{index,mode,pass:false,errorCode:'recognition_or_ui_failed'}}finally{await h?.browser.close().catch(()=>{})}}
async function gpuCapability(){let h;try{h=await browserPage('conversation/');const r=await h.page.evaluate(async()=>{const gpu=!!navigator.gpu;if(!gpu)return{gpuApi:false,adapter:false,fallback:null};const a=await Promise.race([navigator.gpu.requestAdapter({powerPreference:'high-performance'}).catch(()=>null),new Promise(r=>setTimeout(()=>r(null),3000))]);if(!a)return{gpuApi:true,adapter:false,fallback:null};const fallback=typeof a.info?.isFallbackAdapter==='boolean'?a.info.isFallbackAdapter:typeof a.isFallbackAdapter==='boolean'?a.isFallbackAdapter:null;return{gpuApi:true,adapter:true,fallback,buffer256MiB:a.limits.maxBufferSize>=268435456,storage128MiB:a.limits.maxStorageBufferBindingSize>=134217728}});emit({stage:'webgpu_capability_only',...r})}catch{emit({stage:'webgpu_capability_only',gpuApi:null,adapter:null,errorCode:'capability_unavailable'})}finally{await h?.browser.close().catch(()=>{})}}
(async()=>{await serverStart();await gpuCapability();let rows=[];for(const index of [1,2,0]){const target=TEST_PHRASES[index];const t=await ttsProof(target,'asr_latency_synthetic_'+index,{needPcm:true});if(!t.ok)continue;const v=vadMeasurement(t.pcm,t.sampleRate,index);emit({stage:'vad_candidate',...v});const fixture=makeFakeMic(t.pcm,t.sampleRate);for(const mode of ['endpoint','stream']){const r=await actualAsr(fixture,target,index,mode);rows.push(r);emit({stage:'asr_latency',...r})}fs.unlinkSync(fixture.file)}const endpoint=rows.filter(r=>r.mode==='endpoint'),stream=rows.filter(r=>r.mode==='stream');report('asr_stream_comparison',endpoint.length===3&&stream.length===3&&stream.filter(r=>r.exact).length>=endpoint.filter(r=>r.exact).length&&stream.some(r=>r.partialBeforeFinish),{endpointExact:endpoint.filter(r=>r.exact).length,streamExact:stream.filter(r=>r.exact).length,streamPartialBeforeFinish:stream.filter(r=>r.partialBeforeFinish).length});report('network_guard',externalRequests===0&&nonGetRequests===0,{externalRequests,nonGetRequests,browserErrors});if(fail)process.exitCode=1})().catch(()=>{report('proof',false,{errorCode:'setup'});process.exitCode=1}).finally(()=>server?.close());
