import test from 'node:test';import assert from 'node:assert/strict';import {CaptureController} from '../docs/asr/capture-controller.mjs';
import {readFile} from 'node:fs/promises';import {createHash} from 'node:crypto';import {createRequire} from 'node:module';import {fileURLToPath} from 'node:url';
const require=createRequire(import.meta.url);const sleep=ms=>new Promise(r=>setTimeout(r,ms));
function harness({getMedia,timeout=50,maxMs=100,allow=true}={}){
 const track={stopped:0,stop(){this.stopped++},onended:null};const stream={getTracks:()=>[track]};
 const node={port:{onmessage:null},connect(){},disconnect(){}};
 const ctx={state:'running',audioWorklet:{addModule:async()=>{}},resume:async()=>{},close(){this.closed=true},createMediaStreamSource:()=>({connect(){},disconnect(){}}),createGain:()=>({gain:{value:1},connect(){},disconnect(){}}),destination:{}};
 const session={starts:0,appends:0,cancels:0,finishes:0,start(){this.starts++},append(){this.appends++;return true},finish(){this.finishes++;return true},cancel(){this.cancels++}};
 const states=[];let meter=0;
 const c=new CaptureController({session,getMedia:getMedia||(()=>Promise.resolve(stream)),makeContext:()=>ctx,makeNode:()=>node,allowed:()=>allow,onState:(x,t)=>states.push([x,t]),onMeter:v=>meter=v,timeout,maxMs});
 return {c,track,stream,node,ctx,session,states,get meter(){return meter}};
}
test('local capture lifecycle: explicit start, frames, finish, done',async()=>{
 const h=harness();assert.equal(await h.c.start(),true);assert.equal(h.session.starts,1);h.node.port.onmessage({data:new Int16Array(320).fill(200)});assert.equal(h.session.appends,1);assert(h.meter>0);assert(h.c.finish());assert.equal(h.track.stopped,1);assert(h.ctx.closed);assert.equal(h.session.finishes,1);assert.equal(h.c.state,'processing');h.c.done();assert.equal(h.c.state,'idle');
});
test('late microphone permission after cancellation is stopped without recording',async()=>{
 let release;const h=harness({getMedia:()=>new Promise(r=>release=r)});const p=h.c.start();h.c.cancel();release(h.stream);assert.equal(await p,false);await sleep(1);assert.equal(h.track.stopped,1);assert.equal(h.session.starts,0);assert(h.ctx.closed);
});
test('permission timeout and denial safely close local contexts',async()=>{
 let release;const h=harness({timeout:8,getMedia:()=>new Promise(r=>release=r)});assert.equal(await h.c.start(),false);release(h.stream);await sleep(1);assert.equal(h.track.stopped,1);assert.equal(h.session.starts,0);assert.equal(h.c.state,'idle');assert(h.ctx.closed);
 const denied=harness({getMedia:()=>Promise.reject(Object.assign(Error('denied'),{name:'NotAllowedError'}))});assert.equal(await denied.c.start(),false);assert(denied.ctx.closed);assert.match(denied.states.at(-1)[1],/denied/);
});
test('hard cap stops mic and consent gate refuses start',async()=>{
 const h=harness({maxMs:8});await h.c.start();await sleep(20);assert.equal(h.session.finishes,1);assert.equal(h.track.stopped,1);assert.equal(h.c.state,'processing');
 const disallowed=harness({allow:false});assert.equal(await disallowed.c.start(),false);assert.equal(disallowed.session.starts,0);
});
test('GitHub Pages relative asset paths and conservative microphone CSP',async()=>{
 const html=await readFile(new URL('../docs/asr/index.html',import.meta.url),'utf8');
 assert.match(html,/script-src 'self' 'wasm-unsafe-eval'/);assert.match(html,/worker-src 'self'/);assert.match(html,/connect-src 'self'/);assert(!html.includes("'unsafe-eval'"));
 for(const name of ['asr.css','asr-page.mjs','local-session.js']){assert(html.includes('./'+name));await readFile(new URL('../docs/asr/'+name,import.meta.url));}
 const page=await readFile(new URL('../docs/asr/asr-page.mjs',import.meta.url),'utf8');assert(page.includes("new URL('./worker.js',import.meta.url)"));assert(!page.includes('fetch('));
 const worker=await readFile(new URL('../docs/asr/worker.js',import.meta.url),'utf8');assert(worker.includes("new URL('needle/needle.wasm',self.location.href)"));assert(!worker.includes('https://'));
});
test('actual pinned WebAssembly runtime loads with no model/audio and expected exports',async()=>{
 const base=new URL('../docs/asr/needle/',import.meta.url),wasm=await readFile(new URL('needle.wasm',base)),js=await readFile(new URL('needle.js',base));
 assert.equal(createHash('sha256').update(wasm).digest('hex'),'a6f87da3e7a9e83c13982979f115cf0afa4b1a63641e58f31aa87dec8afd13d2');
 assert.equal(createHash('sha256').update(js).digest('hex'),'a675c66f506a1b6f922d852c0cc0b82a843ce9d0fab6a80a408106f516df126f');
 const create=require(fileURLToPath(new URL('needle.js',base)));const m=await create({wasmBinary:wasm,print:()=>{},printErr:()=>{}});
 assert.equal(m._needle_models(),0);assert.equal(m._needle_load.length,2);assert.equal(m._needle_transcribe.length,7);assert.equal(m._needle_stream_transcribe_process.length,6);assert.equal(m._needle_stream_transcribe_stop.length,2);
});

