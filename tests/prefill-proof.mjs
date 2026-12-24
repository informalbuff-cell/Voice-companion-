// One-time browser proof. Actual public pinned models, synthetic fixed phrase only.
// Never log model replies, ASR transcripts, audio samples, local paths or raw browser errors.
import http from 'node:http';import fs from 'node:fs';import path from 'node:path';import{createRequire}from'node:module';import{fileURLToPath}from'node:url';
import{FIXTURES,fixtureText}from'../docs/conversation/core.mjs';
const root=path.resolve('docs'),prefix='/Voice-companion-/',temp=path.resolve(process.env.VOICE_PROOF_TEMP||'');
if(!process.env.VOICE_PROOF_TEMP)throw Error('Missing isolated proof directory');
const require=createRequire(path.join(temp,'package.json')), {chromium}=require('playwright');
const phrase=FIXTURES.te[1],model=path.join(temp,'models/dhir.gguf'),shruti=path.join(temp,'models/shruti-telugu.cact'),ttsFiles=['config.json','onnx_manifest.json','text_encoder.onnx','flow_decoder.onnx','vocoder.onnx'].map(f=>path.join(temp,'models/tts',f));
const mime={'.html':'text/html; charset=utf-8','.mjs':'text/javascript; charset=utf-8','.js':'text/javascript; charset=utf-8','.css':'text/css','.wasm':'application/wasm','.json':'application/json','.txt':'text/plain; charset=utf-8'};
let server,origin,fail=false,externalRequests=0,nonGetRequests=0,browserErrors=0;
const round=x=>Math.round(x),wait=ms=>new Promise(r=>setTimeout(r,ms)),emit=x=>console.log(JSON.stringify(x));
function report(stage,pass,metrics={}){emit({stage,pass:!!pass,...metrics});if(!pass)fail=true;}
function serverStart(){return new Promise((resolve,reject)=>{server=http.createServer((req,res)=>{
 try{const url=new URL(req.url,'http://localhost');if(req.method!=='GET'||!url.pathname.startsWith(prefix)){res.writeHead(404);res.end();return}
 const rel=decodeURIComponent(url.pathname.slice(prefix.length)),special=['__proof/prefill-worker.mjs','__proof/prefill-policy.mjs','__proof/llm-ab-policy.mjs'].includes(rel);let f=special?path.resolve('tests',rel.split('/').at(-1)):path.resolve(root,rel);if(!special&&!f.startsWith(root+path.sep)&&f!==root){res.writeHead(403);res.end();return}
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
(async()=>{await serverStart();let h;try{h=await browserPage('conversation/');const p=h.page;await p.setInputFiles('#model',model);await p.check('#consent');const result=await p.evaluate(async()=>{const file=document.querySelector('#model').files[0],w=new Worker(new URL('../__proof/prefill-worker.mjs',location.href),{type:'module'});let seq=0;const call=(type,data,timeout)=>new Promise((resolve,reject)=>{const id=++seq,timer=setTimeout(()=>{w.terminate();reject(Error('timeout'))},timeout);w.onmessage=({data:m})=>{if(m.id!==id)return;clearTimeout(timer);m.ok?resolve(m.result):reject(Error(m.error))};w.onerror=()=>{clearTimeout(timer);reject(Error('worker'))};w.postMessage({id,type,...data})});try{const start=performance.now();await call('load',{file},180000);const loadMs=Math.round(performance.now()-start);const initial=await call('prime',{},45000);let rows=[];if(initial.usable)for(const index of [1,2,3])rows.push(await call('pair',{index},90000));return{loadMs,initial,rows}}finally{w.terminate()}});report('system_only_prefill',result.initial.usable,{loadMs:result.loadMs,...result.initial});for(const row of result.rows)emit({stage:'paired_prefill',...row});const valid=result.rows.length===3&&result.rows.every(r=>r.control.passed&&r.priming.usable&&r.cache?.passed&&r.parity);const mean=(g,k)=>result.rows.length?Math.round(result.rows.reduce((s,r)=>s+(r[g]?.[k]||0),0)/result.rows.length):null;report('prefix_latency_comparison',valid,{tested:result.rows.length,parityCount:result.rows.filter(r=>r.parity).length,controlFirstTokenMeanMs:mean('control','firstTokenMs'),cacheFirstTokenMeanMs:mean('cache','firstTokenMs'),controlTotalMeanMs:mean('control','totalMs'),cacheTotalMeanMs:mean('cache','totalMs')})}catch{report('prefill_experiment',false,{errorCode:'browser_model_or_zero_token_unsupported'})}finally{await h?.browser.close().catch(()=>{});report('network_guard',externalRequests===0&&nonGetRequests===0,{externalRequests,nonGetRequests,browserErrors});server?.close();if(fail)process.exitCode=1}})();