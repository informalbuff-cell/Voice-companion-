import {loadIndicTiny} from './indic-tiny-local.mjs';
import {verifyRuntimeModule,verifyAndJoinWasm,readSameOrigin} from './runtime-bytes.mjs';
let engine=null,active=false;
self.onmessage=async({data:d})=>{
 const {id,type}=d;
 if(active){self.postMessage({id,type:'error',message:'A local model operation is already running.'});return}
 active=true;
 try{
  if(type==='load'){
   if(engine){await engine.close();engine=null}
   self.postMessage({id,type:'status',message:'Loading pinned local ORT Web runtime…'});
   // Vendor asset must be the separately verified official 1.31.1 WASM subset.
   await verifyRuntimeModule(readSameOrigin);
   const wasmBinary=await verifyAndJoinWasm(readSameOrigin);
   let ort;try{ort=await import('./vendor/ort.wasm.bundle.min.mjs')}catch{throw Error('Pinned ONNX Runtime WASM not installed in this test build. No speech generated.')}
   ort.env.wasm.wasmBinary=wasmBinary;
   engine=await loadIndicTiny({ort,language:d.language,files:d.files,onProgress:message=>self.postMessage({id,type:'status',message})});
   self.postMessage({id,type:'loaded',language:engine.language});
  }else if(type==='generate'){
   if(!engine)throw Error('Load and verify the selected local model first.');
   self.postMessage({id,type:'status',message:'Running actual local encoder, flow and vocoder…'});
   const x=await engine.synthesize(d.text,{voice:d.voice,speed:1});
   self.postMessage({id,type:'audio',sampleRate:x.sampleRate,voice:x.voice,language:x.language,wallMs:x.wallMs,pcm:x.pcm},[x.pcm.buffer]);
  }else throw Error('Unknown operation.');
 }catch(e){self.postMessage({id,type:'error',message:String(e?.message||'Local TTS failed').slice(0,180)})}finally{active=false}
};