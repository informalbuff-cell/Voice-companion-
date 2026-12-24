'use strict';
const assert=require('node:assert/strict'),{LocalASRSession}=require('./local-session.js'),{Resample16k}=require('./resample.js'),{verify}=require('./engine.js'),{webcrypto}=require('node:crypto');
function fake(){return {sent:[],postMessage(m){this.sent.push(m)},terminate(){this.terminated=true},emit(m){this.onmessage({data:m})}}}
(async()=>{
 // Continuous resampling consistency across arbitrary packet boundaries.
 const input=Float32Array.from({length:44100},(_,i)=>Math.sin(i/20)),r=new Resample16k(44100);let out=[];
 for(let i=0;i<input.length;i+=127)out.push(...r.push(input.slice(i,i+127)));
 assert.equal(out.length,16000);const one=new Resample16k(44100).push(input);assert.deepEqual(out,Array.from(one));
 const w=fake(),events=[],s=new LocalASRSession({worker:w,listen:m=>events.push(m)});
 w.emit({type:'ready'});let id=s.start();for(let i=0;i<40;i++)s.append(new Int16Array(320));s.finish();
 assert.equal(w.sent.at(-1).type,'endpoint');assert.equal(w.sent.at(-1).pcm.length,12800);
 s.cancel();w.emit({type:'final',id,committed:'stale'});assert(!events.some(x=>x.committed==='stale'));w.emit({type:'cancelled',id});
 id=s.start('stream');w.emit({type:'started',id});for(let i=0;i<50;i++)s.append(new Int16Array(320));
 assert.equal(w.sent.at(-1).type,'chunk');assert.equal(w.sent.at(-1).pcm.length,16000);for(let i=0;i<90;i++)s.append(new Int16Array(320));
 assert.equal(w.sent.filter(x=>x.type==='chunk').length,1); // exactly one in-flight
 w.emit({type:'partial',id,ms:1600,pending:'partial'});
 assert.equal(w.sent.filter(x=>x.type==='chunk').length,2);assert.equal(w.sent.at(-1).pcm.length,28800);
 s.finish();w.emit({type:'partial',id,ms:100,pending:'pending'});assert.equal(w.sent.at(-1).type,'end');
 w.emit({type:'final',id,committed:'final'});assert.equal(events.at(-1).committed,'final');
 id=s.start('stream');assert.equal(s.active.mode,'endpoint');s.cancel(); // overload degrades locally
 s.close();assert(w.terminated);
 await assert.rejects(()=>verify(new Uint8Array(5),5,'00',webcrypto.subtle),/mismatch/);
 console.log('PASS mock: resampler continuity, endpoint, cancelled stale response, one in-flight adaptive batching, local-only degradation, checksum rejection');
})().catch(e=>{console.error(e);process.exitCode=1});

