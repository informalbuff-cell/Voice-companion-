import {nativeChunks,durationFrames,lengthRegulate,vocosIstft} from '../docs/tts/indic-tiny-local.mjs';

import readline from 'node:readline';import assert from 'node:assert/strict';
const dec=s=>{const bytes=Buffer.from(s,'base64');return new Float32Array(bytes.buffer,bytes.byteOffset,bytes.length/4)};
const maxDiff=(a,b)=>{assert.equal(a.length,b.length);let d=0,sum=0,p=0;for(let i=0;i<a.length;i++){const e=a[i]-b[i];d=Math.max(d,Math.abs(e));sum+=e*e;p+=b[i]*b[i]}return {max:d,rms:Math.sqrt(sum/a.length),relativeRms:Math.sqrt(sum/Math.max(p,1e-20))}};
let tokenCount=0,rows=0;
for await(const line of readline.createInterface({input:process.stdin,crlfDelay:Infinity})){
 const v=JSON.parse(line);
 if(v.kind==='token'){
 for(const x of v.examples){assert.deepEqual(nativeChunks(x.text,v.cfg),x.chunks);tokenCount++}
 for(const x of ['solar energy','2','😀','abc '+v.examples[0].text])assert.throws(()=>nativeChunks(x,v.cfg));
 console.log(v.lang+' native token contract: '+v.examples.length+' exact Python matches; mixed/digits/emoji rejected');
 }else{
 const d=durationFrames(dec(v.logw),v.scale);assert.equal(d.y,v.y);assert.equal(d.pad,v.pad);assert(maxDiff(d.w,dec(v.w)).max<1e-7);
 const lr=lengthRegulate(dec(v.mu_x),d.w,d.y,d.pad);assert.equal(maxDiff(lr.mu,dec(v.mu)).max,0);assert.equal(maxDiff(lr.mask,dec(v.mask)).max,0);
 const t=performance.now(),a=vocosIstft(dec(v.real),dec(v.imag),v.frames);const ms=performance.now()-t;
 const err=maxDiff(a,dec(v.pcm));assert(err.max<2e-6);rows++;console.log(JSON.stringify({lang:v.lang,voice:v.voice,frames:v.frames,audio_seconds:a.length/24000,native_ort_full_inference_ms:+v.native_wall_ms.toFixed(1),js_dsp_ms:+ms.toFixed(1),max_sample_error:err.max,relative_rms_error:err.relativeRms}));
 }
}
assert.equal(rows,4);assert.equal(tokenCount,17);console.log('PASS: JavaScript tokenization, duration regulation and Vocos ISTFT parity with approved actual ORT model outputs. This is not ORT Web/browser inference evidence.');
