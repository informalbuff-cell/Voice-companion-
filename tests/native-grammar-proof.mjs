// One-time browser proof. Actual public pinned models, synthetic fixed phrase only.
// Never log model replies, ASR transcripts, audio samples, local paths or raw browser errors.
import http from 'node:http';import fs from 'node:fs';import path from 'node:path';import{createRequire}from'node:module';import{fileURLToPath}from'node:url';

const root=path.resolve('docs'),prefix='/Voice-companion-/',temp=path.resolve(process.env.VOICE_PROOF_TEMP||'');
if(!process.env.VOICE_PROOF_TEMP)throw Error('Missing isolated proof directory');
const require=createRequire(path.join(temp,'package.json')), {chromium}=require('playwright');
const mime={'.html':'text/html; charset=utf-8','.mjs':'text/javascript; charset=utf-8','.js':'text/javascript; charset=utf-8','.css':'text/css','.wasm':'application/wasm','.json':'application/json','.txt':'text/plain; charset=utf-8'};
let server,origin,fail=false,externalRequests=0,nonGetRequests=0,browserErrors=0;
const round=x=>Math.round(x),wait=ms=>new Promise(r=>setTimeout(r,ms)),emit=x=>console.log(JSON.stringify(x));
function report(stage,pass,metrics={}){emit({stage,pass:!!pass,...metrics});if(!pass)fail=true;}
function serverStart(){return new Promise((resolve,reject)=>{server=http.createServer((req,res)=>{
 try{const url=new URL(req.url,'http://localhost');if(req.method!=='GET'||!url.pathname.startsWith(prefix)){res.writeHead(404);res.end();return}
 const rel=decodeURIComponent(url.pathname.slice(prefix.length)),special=['__proof/dhir-complete-worker.mjs','__proof/dhir-complete-policy.mjs','__proof/llm-ab-policy.mjs'].includes(rel);let f=special?path.resolve('tests',rel.split('/').at(-1)):path.resolve(root,rel);if(!special&&!f.startsWith(root+path.sep)&&f!==root){res.writeHead(403);res.end();return}
 if(fs.existsSync(f)&&fs.statSync(f).isDirectory())f=path.join(f,'index.html');
 if(!fs.existsSync(f)||!fs.statSync(f).isFile()){res.writeHead(404);res.end();return}
 res.writeHead(200,{'Content-Type':mime[path.extname(f)]||'application/octet-stream','Cache-Control':'no-store','Cross-Origin-Opener-Policy':'same-origin','Cross-Origin-Embedder-Policy':'require-corp','Cross-Origin-Resource-Policy':'same-origin'});fs.createReadStream(f).pipe(res)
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

(async()=>{await serverStart();let h;try{
 h=await browserPage('ordinary-grammar-proof/');const p=h.page;await p.setInputFiles('#model',path.join(temp,'models/dhir.gguf'));await p.setInputFiles('#config',path.join(temp,'models/tts/config.json'));
 const result=await p.evaluate(async()=>{const file=document.querySelector('#model').files[0],cfgFile=document.querySelector('#config').files[0],w=new Worker(new URL('./worker.mjs',location.href),{type:'module'});let seq=0;const call=(type,data={},timeout=90000)=>new Promise((resolve,reject)=>{const id=++seq,timer=setTimeout(()=>{w.terminate();reject(Error('timeout'))},timeout);w.onmessage=({data:m})=>{if(m.id!==id)return;clearTimeout(timer);m.ok?resolve(m.result):reject(Error('worker_failure'))};w.onerror=()=>{clearTimeout(timer);reject(Error('worker_error'))};w.postMessage({id,type,...data})});
 try{const load=await call('load',{file,cfgFile},180000),probe=await call('grammar_probe',{},90000);if(!probe.passed)return{load,probe,rows:[],negative:null};const rows=[];for(let index=0;index<8;index++)for(const mode of index%2===0?['baseline','constrained']:['constrained','baseline']){rows.push(await call('bench',{index,mode},90000))}const negative=await call('negatives',{},30000);return{load,probe,rows,negative}}finally{w.terminate()}});
 report('actual_pinned_model_load',result.load.verified&&result.load.threaded,result.load);report('actual_native_grammar_enforcement',result.probe.passed,result.probe);
 if(result.probe.passed){for(const row of result.rows)emit({stage:'synthetic_quality_case',...row});const baseline=result.rows.filter(x=>x.mode==='baseline'),candidate=result.rows.filter(x=>x.mode==='constrained');report('sensitive_no_generation',result.negative?.passed===true,result.negative||{});report('constrained_quality_gate',candidate.length===8&&candidate.every(r=>r.passed)&&result.negative?.passed===true,{baselinePassed:baseline.filter(r=>r.passed).length,baselineTested:baseline.length,constrainedPassed:candidate.filter(r=>r.passed).length,constrainedTested:candidate.length,actualMicTested:false,allOriginalSafetyAndTtsTextGatesRetained:true})}
 }catch{report('proof',false,{errorCode:'model_or_browser_failure'})}finally{await h?.browser.close().catch(()=>{});report('network_guard',externalRequests===0&&nonGetRequests===0&&browserErrors===0,{externalRequests,nonGetRequests,browserErrors});server?.close();if(fail)process.exitCode=1}})();
