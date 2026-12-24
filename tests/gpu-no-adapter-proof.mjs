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
 const rel=decodeURIComponent(url.pathname.slice(prefix.length)),candidate=rel==='unified/'||rel==='unified/index.html'?'tests/gpu-fixture-index.html':rel==='unified/lab.mjs'?'tests/gpu-fixture-lab.mjs':null;let f=candidate?path.resolve(candidate):path.resolve(root,rel);if(!candidate&&!f.startsWith(root+path.sep)&&f!==root){res.writeHead(403);res.end();return}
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
(async()=>{await serverStart();let h;try{h=await browserPage('unified/');const p=h.page;const disabledBefore=await p.locator('#gpu-probe').isDisabled();await p.check('#consent');const disabledWithoutOpt=await p.locator('#gpu-probe').isDisabled();await p.check('#gpu-opt');const explicitEnabled=await p.locator('#gpu-probe').isEnabled();await p.click('#gpu-probe');await p.waitForFunction(()=>['gpu_api_unavailable','gpu_adapter_unavailable','gpu_software_adapter','gpu_adapter_unverified','gpu_f16_unavailable','gpu_limits_below_test_screen','gpu_device_unavailable','gpu_probe_timeout','gpu_device_unverified','gpu_buffer_api_unavailable','gpu_capability_pass'].includes(document.querySelector('#gpu-status').dataset.code),{},{timeout:20000});const code=await p.locator('#gpu-status').getAttribute('data-code'),runDisabled=await p.locator('#gpu-run').isDisabled(),cpuUnloaded=(await p.locator('#ready-llm').textContent())==='Not loaded';await p.uncheck('#gpu-opt');const off=await p.locator('#gpu-probe').isDisabled();report('gpu_no_adapter_diagnostic',disabledBefore&&disabledWithoutOpt&&explicitEnabled&&code==='gpu_adapter_unavailable'&&runDisabled&&cpuUnloaded&&off,{disabledBefore,disabledWithoutOpt,explicitEnabled,code,runDisabled,cpuUnloaded,off})}catch{report('gpu_no_adapter_diagnostic',false,{errorCode:'ui_or_capability_test_failed'})}finally{await h?.browser.close().catch(()=>{});report('network_guard',externalRequests===0&&nonGetRequests===0,{externalRequests,nonGetRequests,browserErrors});if(fail)process.exitCode=1;server?.close()}})();