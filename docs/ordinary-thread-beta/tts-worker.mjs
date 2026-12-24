// Scoped worker entry: no model change, require actual worker isolation.
import '../tts/worker.mjs';
const handle=self.onmessage;
self.onmessage=event=>{if(!self.crossOriginIsolated||typeof SharedArrayBuffer!=='function'){self.postMessage({id:event.data?.id,type:'error',message:'Isolated speech worker required.'});return}return handle(event)};
