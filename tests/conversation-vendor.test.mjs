import test from 'node:test';import assert from 'node:assert/strict';import {readFile} from 'node:fs/promises';import {createHash} from 'node:crypto';
import {Wllama} from '../docs/conversation/vendor/wllama/index.js';import {createSHA256} from '../docs/conversation/vendor/hash-wasm/index.esm.js';
const base=new URL('../docs/conversation/vendor/',import.meta.url);
test('official pinned wllama runtime compiles and imports, hash-wasm incremental hash is genuine',async()=>{
 const assets=[['wllama/index.js','39fe66c525981b00933f01f2d974cca051fd408cac27cf00720f8daf0421ac39'],['wllama/wasm/wllama.wasm','4479bbad00e1d88b434c846313ceac3e47b4fb96107e691546e78ea3d99f62f5'],['hash-wasm/index.esm.js','2d6333a619d7f64adc313a38732425fc0c6f0baaa36c1419cf05672bcd89340d']];
 for(const [name,sha] of assets){const b=await readFile(new URL(name,base));assert.equal(createHash('sha256').update(b).digest('hex'),sha);if(name.endsWith('.wasm')){const m=await WebAssembly.compile(b);assert(WebAssembly.Module.exports(m).length>0)}}
 assert.equal(typeof Wllama,'function');assert.equal(Wllama.getLibllamaVersion(),'b13358-08c00f2');
 const h=await createSHA256();h.init();h.update(new Uint8Array([97]));h.update(new Uint8Array([98,99]));assert.equal(h.digest('hex'),'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad');
});
test('fixture-only page and local worker disable compatibility CDN',async()=>{
 const html=await readFile(new URL('../docs/conversation/index.html',import.meta.url),'utf8');assert.match(html,/worker-src 'self' blob:/);assert.match(html,/connect-src 'self'/);assert(!html.includes('textarea'));assert(!html.includes('contenteditable'));
 const worker=await readFile(new URL('../docs/conversation/dhir-worker.mjs',import.meta.url),'utf8');assert(worker.includes('setCompat(null)'));assert(worker.includes('n_gpu_layers:0'));assert(worker.includes('n_threads:1'));assert(!worker.includes('loadModelFromUrl'));
});

