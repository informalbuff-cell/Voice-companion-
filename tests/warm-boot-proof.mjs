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
 const rel=decodeURIComponent(url.pathname.slice(prefix.length)),special=['__proof/warm-voice-worker.mjs','__proof/warm-voice-policy.mjs','__proof/llm-ab-policy.mjs','__proof/warm-voice-legacy-worker.mjs','__proof/warm-voice-legacy-policy.mjs'].includes(rel),alias=rel==='docs/conversation/ordinary.mjs';let f=alias?path.resolve(root,'conversation/ordinary.mjs'):special?path.resolve('tests',rel.split('/').at(-1)):path.resolve(root,rel);if(!special&&!f.startsWith(root+path.sep)&&f!==root){res.writeHead(403);res.end();return}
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
(async()=>{await serverStart();let h;try{h=await browserPage('conversation/');const p=h.page;const r=await p.evaluate(async()=>{const boot=(legacy)=>new Promise(resolve=>{let w,done=false,stages=[],ready=false,posted=false;const finish=code=>{if(done)return;done=true;clearTimeout(timer);w?.terminate();resolve({legacy,ready,posted,stages,code})};const timer=setTimeout(()=>finish('timeout'),10000);const send=()=>{try{w.postMessage({type:'load',id:1,file:new File(['GGUF tiny synthetic'],'tiny.gguf')});posted=true}catch{finish('post_error')}};try{w=new Worker(new URL(legacy?'../__proof/warm-voice-legacy-worker.mjs':'../__proof/warm-voice-worker.mjs',location.href),{type:'module'});w.onmessage=({data:m})=>{if(m.type==='boot'&&m.ready===true&&!legacy){ready=true;send();return}if(m.id!==1)return;if(m.type==='stage'){if(m.stage==='hash_start')stages.push(m.stage);return}finish(m.ok?'unexpected_ok':m.error==='model_integrity'?'model_integrity':m.error==='model_or_runtime_failure'?'legacy_integrity_or_runtime':'other_error')};w.onerror=()=>finish('worker_error');if(legacy)send()}catch{finish('worker_create_error')}});const before=await boot(true),after=await boot(false);return{before,after}});emit({stage:'legacy_startup_reproduction',...r.before});report('explicit_ready_static_import',r.after.ready&&r.after.posted&&r.after.stages.includes('hash_start')&&r.after.code==='model_integrity',r.after)}catch{report('boot_setup',false,{errorCode:'browser_or_ui'})}finally{await h?.browser.close().catch(()=>{});report('network_guard',externalRequests===0&&nonGetRequests===0,{externalRequests,nonGetRequests,browserErrors});if(fail)process.exitCode=1;server?.close()}})();