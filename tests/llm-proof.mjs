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
(async()=>{await serverStart();let h;let start=performance.now();try{h=await browserPage('conversation/');const p=h.page;
await p.evaluate(()=>{window.__cspCount=0;document.addEventListener('securitypolicyviolation',()=>window.__cspCount++)});
await p.setInputFiles('#model',model);await p.check('#consent');if(await p.locator('#load').isDisabled())throw Error('browser_unsupported');await p.click('#load');await p.waitForFunction(()=>document.querySelector('#status').textContent.includes('verified and loaded')||document.querySelector('#status').textContent.includes('could not be verified'),{},{timeout:185000}).catch(()=>{});
let a=await p.evaluate(()=>{const s=document.querySelector('#status'),allowed=['worker_create_security','worker_create_type','worker_create_other','worker_post_clone','worker_post_state','worker_post_other','Local worker error','Model timed out and unloaded','model_integrity','memory','worker_runtime','wasm_runtime','local_storage','version_mismatch','runtime_fetch','model_template','reply_gate','model_operation'];return{status:s.textContent.includes('verified and loaded')?'ready':'not_ready',stage:s.dataset.stage||'none',hashBytes:Number(s.dataset.hashBytes)||0,error:allowed.includes(s.dataset.error)?s.dataset.error:s.dataset.error?'unclassified':null,csp:window.__cspCount}});report('llm_load',a.status==='ready',{...a,loadMs:round(performance.now()-start)});
if(a.status==='ready'){await p.selectOption('#language','te');await p.selectOption('#fixture','1');await p.click('#run');await p.waitForFunction(()=>document.querySelector('#status').textContent.includes('fixture completed')||document.querySelector('#status').textContent.includes('generation failed'),{},{timeout:25000}).catch(()=>{});const timing=await p.locator('#timing').textContent(),reply=await p.locator('#reply').textContent();const first=Number(timing?.match(/first token: (\d+) ms/)?.[1]),total=Number(timing?.match(/full text: (\d+) ms/)?.[1]);let final=await p.evaluate(()=>({stage:document.querySelector('#status').dataset.stage||'none'}));report('llm_generation',Number.isFinite(first)&&Number.isFinite(total)&&/[\u0c00-\u0c7f]/u.test(reply),{firstTokenMs:Number.isFinite(first)?first:null,totalMs:Number.isFinite(total)?total:null,nativeReply:/^[\u0c00-\u0c7f\s.!?,"'।]+$/u.test(reply),stage:final.stage});}
await p.click('#reset').catch(()=>{});
}catch{report('llm_diagnostic',false,{errorCode:'setup_or_ui'});}finally{await h?.browser.close().catch(()=>{});report('browser_network_guard',externalRequests===0&&nonGetRequests===0,{externalRequests,nonGetRequests,browserErrors});if(fail)process.exitCode=1;server?.close();}})();