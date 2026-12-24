import test from 'node:test';
import assert from 'node:assert/strict';
import {nativeChunks,durationFrames,lengthRegulate,vocosIstft,loadIndicTiny} from '../docs/tts/indic-tiny-local.mjs';
const mk=(lang,s)=>({language:lang,vocab:{add_blank:true,symbols:['<blank>','<unk>',...[...new Set([...s])].map(c=>'c:'+c)]}});
test('native-only tokenization: no silent code-switch or unsupported text',()=>{
 const te='నమస్కారం.',cfg=mk('te',te+' ');
 const words=nativeChunks(te,cfg);assert.equal(words.length,1);assert.equal(words[0].text,te);assert.equal(words[0].ids.length,2*[...te].length+1);assert.equal(words[0].ids[0],0);assert.equal(words[0].ids.at(-1),0);assert(words[0].ids.every((v,i)=>i%2===0?v===0:v>=2));
 for(const input of ['hello','నమస్కారం 2','నమస్కారం office','😀','నమస్కారం\nనమస్కారం','క్్','నమస్కారం #'])assert.throws(()=>nativeChunks(input,cfg));
 const hi='नमस्ते।',h=mk('hi',hi+' ');assert.equal(nativeChunks(hi,h)[0].text,hi);assert.throws(()=>nativeChunks('आप 2',h));
});
test('duration regulation preserves integer frame mapping, masks and limits',()=>{
 const d=durationFrames(Float32Array.of(0,Math.log(2),Math.log(3)),1);assert.equal(d.y,6);assert.equal(d.pad,6);assert.deepEqual([...d.w],[1,2,3]);
 const q=lengthRegulate(Float32Array.of(1,2,3,4,5,6),d.w,d.y,d.pad,2);assert.deepEqual([...q.mu],[1,2,2,3,3,3,4,5,5,6,6,6]);assert.deepEqual([...q.mask],[1,1,1,1,1,1]);
 const padded=lengthRegulate(Float32Array.of(7,8),Float32Array.of(1,2),3,4,1);assert.deepEqual([...padded.mu],[7,8,8,0]);assert.deepEqual([...padded.mask],[1,1,1,0]);assert.throws(()=>durationFrames(Float32Array.of(30),1));assert.throws(()=>durationFrames(Float32Array.of(0),1));
});
test('Vocos IFFT overlap-add is finite, symmetric and bounded',()=>{const frames=3,n=1024;const re=new Float32Array(513*frames),im=new Float32Array(re.length);const a=vocosIstft(re,im,frames);assert.equal(a.length,512);assert(a.every(x=>x===0));for(let t=0;t<frames;t++)re[t]=1024;const b=vocosIstft(re,im,frames);assert(b.every(Number.isFinite));assert(b.every(x=>x>=1&&x<3));assert.throws(()=>vocosIstft(new Float32Array(1),new Float32Array(1),frames));});
test('no model or unknown language is blocked; no fake speech',async()=>{const ort={InferenceSession:{create:async()=>assert.fail('must not initialize')},Tensor:class{},env:{wasm:{}}};await assert.rejects(loadIndicTiny({ort,language:'en',files:[]}));await assert.rejects(loadIndicTiny({ort,language:'te',files:[]}));});
