// Local, read-only capability guidance. No microphone capture, model fetch, device identifier, upload or persistent fingerprint.
export const MODEL_META=Object.freeze([["shruti-telugu.cact",29742633],["dhir.gguf",1286600224],["config.json",3216],["onnx_manifest.json",3114],["text_encoder.onnx",17692254],["flow_decoder.onnx",19169253],["vocoder.onnx",54150036]].map(([name,bytes])=>Object.freeze({name,bytes})));
export const MODEL_BYTES=MODEL_META.reduce((n,x)=>n+x.bytes,0);
const MARGIN=128*1024*1024;
const finite=n=>Number.isFinite(n)&&n>=0?n:null;
const abort=s=>{if(s?.aborted)throw Error('cancelled')};
const SIMD=Uint8Array.from([0,97,115,109,1,0,0,0,1,5,1,96,0,1,123,3,2,1,0,10,22,1,20,0,253,12,...Array(16).fill(0),11]);
export async function preparedMetadata(nav,signal){
 const sizeMatches=[],wrongSizes=[];
 if(typeof nav.storage?.getDirectory!=='function')return{status:'unavailable',sizeMatches,wrongSizes};
 try{
  const root=await nav.storage.getDirectory();abort(signal);
  const dir=await root.getDirectoryHandle('voice-lab-models-v1',{create:false});abort(signal);
  for(const pin of MODEL_META){try{const f=await (await dir.getFileHandle(pin.name,{create:false})).getFile();abort(signal);if(f.size===pin.bytes)sizeMatches.push(pin.name);else wrongSizes.push(pin.name)}catch(e){if(e?.name!=='NotFoundError')throw e}}
  return{status:'read',sizeMatches,wrongSizes}
 }catch(e){if(signal?.aborted)throw e;if(e?.name==='NotFoundError')return{status:'absent',sizeMatches,wrongSizes};return{status:'unavailable',sizeMatches:[],wrongSizes:[]}}
}
export function decide(x){
 const core=['secure','crypto','wasm','simd','jspi','worker','audioWorklet','micApi'].every(k=>x[k]===true);
 const matched=MODEL_META.filter(p=>x.cache?.sizeMatches?.includes(p.name));const cachedBytes=matched.reduce((n,p)=>n+p.bytes,0),allSizeMatched=matched.length===MODEL_META.length;
 const missingBytes=MODEL_BYTES-cachedBytes,free=x.quota!==null&&x.usage!==null?Math.max(0,x.quota-x.usage):null;
 const preparation=x.opfs===true&&x.locks===true?(allSizeMatched?'size_matched':free===null?'quota_unknown':free>=missingBytes+MARGIN?'space_estimate_ok':'space_estimate_low'):'not_available';
 const ramHint=x.memoryGiB===null?'unknown':x.memoryGiB<=2?'high_risk':x.memoryGiB<=4?'caution':'moderate';
 const storageHold=!allSizeMatched&&free!==null&&free<missingBytes+MARGIN;
 const ordinaryCandidate=core&&x.micPermission!=='denied'&&ramHint!=='high_risk'&&!storageHold;
 return{core,missingBytes,cachedBytes,allSizeMatched,freeEstimate:free,preparation,ramHint,storageHold,ordinaryCandidate,threadCandidate:ordinaryCandidate&&x.serviceWorker===true&&x.cores!==null&&x.cores>=2};
}
export async function inspectDevice({nav=globalThis.navigator,win=globalThis,signal}={}){
 abort(signal);let quota=null,usage=null,micPermission='unknown',wasm=false,simd=false;
 try{wasm=typeof win.WebAssembly?.validate==='function';simd=wasm&&win.WebAssembly.validate(SIMD)}catch{}
 try{if(typeof nav.storage?.estimate==='function'){const e=await nav.storage.estimate();quota=finite(e?.quota);usage=finite(e?.usage)}}catch{}abort(signal);
 try{if(typeof nav.permissions?.query==='function'){const p=await nav.permissions.query({name:'microphone'});if(['granted','denied','prompt'].includes(p?.state))micPermission=p.state}}catch{}abort(signal);
 const cache=await preparedMetadata(nav,signal);abort(signal);const Audio=win.AudioContext||win.webkitAudioContext;
 const x={secure:win.isSecureContext===true,crypto:typeof win.crypto?.subtle?.digest==='function',wasm,simd,jspi:typeof win.WebAssembly?.Suspending==='function'&&typeof win.WebAssembly?.promising==='function',worker:typeof win.Worker==='function',audioWorklet:typeof Audio==='function'&&typeof win.AudioWorkletNode==='function'&&'audioWorklet' in Audio.prototype,micApi:typeof nav.mediaDevices?.getUserMedia==='function',opfs:typeof nav.storage?.getDirectory==='function',locks:typeof nav.locks?.request==='function',serviceWorker:!!nav.serviceWorker,cores:finite(nav.hardwareConcurrency),memoryGiB:finite(nav.deviceMemory),micPermission,quota,usage,cache};
 return {...x,...decide(x)};
}
