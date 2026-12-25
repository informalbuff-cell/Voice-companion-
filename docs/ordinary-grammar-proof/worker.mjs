import{Wllama}from'../conversation/vendor/wllama/index.js';import{createSHA256}from'../conversation/vendor/hash-wasm/index.esm.js';import{verifyFile,DHIR}from'../conversation/core.mjs';import{FIXTURES,NEGATIVES,grammarProbe,generateConstrained,baselineWithDiagnostics}from'./policy.mjs';
let engine=null,cfg=null,busy=false,grammarOK=false;const seen=new Set();let calls=0;
const allowedError=e=>/^(reply_[a-z_]+|grammar_shape|tts_text_gate|out_of_scope|unsupported_mixed_word)$/.test(e.message)?e.message:'other';
self.onmessage=async({data:m})=>{if(busy||!Number.isSafeInteger(m?.id))return;busy=true;try{
 if(m.type==='load'){
  if(!self.crossOriginIsolated||typeof SharedArrayBuffer!=='function'||navigator.hardwareConcurrency<2)throw Error('isolation');
  await verifyFile(m.file,createSHA256,DHIR);const b=new Uint8Array(await m.cfgFile.arrayBuffer());const sha=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',b)),x=>x.toString(16).padStart(2,'0')).join('');if(b.length!==3216||sha!=='ef321553a2be00d932d2741ed03c83d7fd01901aebe00b4fe6e43bafdaab67e0')throw Error('config_integrity');cfg=JSON.parse(new TextDecoder().decode(b));b.fill(0);
  engine=new Wllama({default:new URL('../conversation/vendor/wllama/wasm/wllama.wasm',import.meta.url).href},{logger:{debug(){},log(){},warn(){},error(){}},suppressNativeLog:true});engine.setCompat(null);const t=performance.now();await engine.loadModel([m.file],{n_ctx:512,n_threads:2,n_gpu_layers:0,n_parallel:1,n_batch:128,n_ubatch:128,rpc_workers:0,warmup:false});if(!engine.isModelLoaded()||engine.useMultiThread!==true)throw Error('thread_path');self.postMessage({id:m.id,ok:true,result:{verified:true,threaded:true,loadMs:Math.round(performance.now()-t)}})
 }else if(m.type==='grammar_probe'&&engine){const r=await grammarProbe(engine);grammarOK=r.passed;self.postMessage({id:m.id,ok:true,result:r})
 }else if(m.type==='bench'&&engine&&grammarOK&&Number.isInteger(m.index)&&FIXTURES[m.index]){const f=FIXTURES[m.index];let r;if(m.mode==='baseline'){r=await baselineWithDiagnostics(engine,f.input,cfg)}else if(m.mode==='constrained'){
  try{const x=await generateConstrained(engine,f.input,cfg);const distinct=!seen.has(x.text);seen.add(x.text);r={passed:distinct,distinct,firstTokenMs:x.firstTokenMs,totalMs:x.totalMs,diagnostic:x.diagnostic,speakable:true}}catch(e){r={passed:false,errorCode:allowedError(e),diagnostic:e.diagnostic??null}}
 }else throw Error('mode');self.postMessage({id:m.id,ok:true,result:{caseId:f.id,intent:f.intent,mode:m.mode,...r}})
 }else if(m.type==='negatives'&&engine&&grammarOK){
  const wrapped={createChatCompletion:async args=>{calls++;return engine.createChatCompletion(args)}};const before=calls;let denied=0;for(const input of NEGATIVES){try{await generateConstrained(wrapped,input,cfg)}catch(e){if(['out_of_scope','unsupported_mixed_word'].includes(e.message))denied++}}self.postMessage({id:m.id,ok:true,result:{tested:NEGATIVES.length,denied,modelCalls:calls-before,passed:denied===NEGATIVES.length&&calls===before}})
 }else throw Error('unsupported_operation')
}catch{self.postMessage({id:m.id,ok:false,error:'model_or_grammar_runtime_failure'})}finally{busy=false}};
