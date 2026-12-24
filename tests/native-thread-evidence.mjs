// Numeric observation only from an instrumented WASM's actual llama context getters.
export class NativeThreadEvidence {
 constructor(){this.count=null;this.batch=null;this.heap=null;this.conflict=false}
 observe(...args){for(const a of args){if(typeof a!=='string')continue;for(const line of a.split('\n')){const m=line.trim().match(/^VOICE_PROOF_NATIVE_CONTEXT n_threads=(\d+) n_threads_batch=(\d+) heap_bytes=(\d+)$/);if(!m)continue;const [n,b,h]=m.slice(1).map(Number);if(![n,b,h].every(Number.isSafeInteger)||n<1||n>128||b<1||b>128||h<128*1024*1024||h>4294967296||h%65536!==0){this.conflict=true;continue}if(this.count!==null&&(this.count!==n||this.batch!==b||this.heap!==h))this.conflict=true;this.count=n;this.batch=b;this.heap=h}}}
 verify(requested,selected){return !this.conflict&&this.count===requested&&this.batch===requested&&this.heap!==null&&(requested===1?selected===false:selected===true)}
}
