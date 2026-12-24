// Optional local validation, never run in CI without private local approved files.
// Usage: node tests/tts-local-wasm.mjs /absolute/path/to/models
import fs from 'node:fs/promises';import assert from 'node:assert/strict';
import * as ort from '../docs/tts/vendor/ort.wasm.bundle.min.mjs';
import {loadIndicTiny} from '../docs/tts/indic-tiny-local.mjs';
const base=process.argv[2];if(!base)throw Error('Supply local models directory with indic-tiny-te and indic-tiny-hi.');
ort.env.wasm.wasmBinary=new Uint8Array(await fs.readFile(new URL('../docs/tts/vendor/ort-wasm-simd-threaded.wasm',import.meta.url)));
for(const lg of ['te','hi']){const dir=base+'/indic-tiny-'+lg,paths=['config.json','onnx/onnx_manifest.json','onnx/text_encoder.onnx','onnx/flow_decoder.onnx','onnx/vocoder.onnx'];let files=await Promise.all(paths.map(async p=>new File([await fs.readFile(dir+'/'+p)],p.split('/').at(-1))));const start=performance.now(),engine=await loadIndicTiny({ort,language:lg,files,onProgress:s=>console.log(lg+' '+s)});console.log(lg+' load ms '+Math.round(performance.now()-start));files=null;try{for(const voice of ['male','female']){const x=await engine.synthesize(lg==='te'?'మీరు ఎలా ఉన్నారు?':'आप कैसे हैं?',{voice,seed:123});assert(x.pcm.length>2000&&x.sampleRate===24000);let rms=0,peak=0;for(const p of x.pcm){assert(Number.isFinite(p));rms+=p*p;peak=Math.max(peak,Math.abs(p))}rms=Math.sqrt(rms/x.pcm.length);assert(rms>1e-5);console.log(JSON.stringify({language:lg,voice,seconds:x.pcm.length/x.sampleRate,wallMs:x.wallMs,rms,peak,runtime:'ONNX Runtime Web 1.31.1 single-thread WASM in Node'}))}}finally{await engine.close()}}
console.log('PASS: actual ORT Web WASM generated local PCM. Node only, not Android device proof.');
