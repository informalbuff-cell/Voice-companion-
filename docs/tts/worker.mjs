import {loadIndicTiny} from './indic-tiny-local.mjs';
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
   let ort;try{ort=await import('./vendor/ort.wasm.bundle.min.mjs')}catch{throw Error('Pinned ONNX Runtime WASM not installed in this test build. No speech generated.')}
   const bin=await fetch(new URL('./vendor/ort-wasm-simd-threaded.wasm',import.meta.url),{credentials:'same-origin',cache:'no-store'});if(!bin.ok)throw Error('Pinned WASM binary is missing. No speech generated.');const bytes=new Uint8Array(await bin.arrayBuffer());const hash=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),x=>x.toString(16).padStart(2,'0')).join('');if(bytes.length!==14848852||hash!=='4b884c203b0fa48d057be3332c65513ff85aa3c5bddd6946acc0fab7ecda001d')throw Error('Pinned WASM runtime integrity mismatch.');ort.env.wasm.wasmBinary=bytes;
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