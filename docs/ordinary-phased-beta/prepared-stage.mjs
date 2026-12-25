// Prepared file snapshots are UNVERIFIED here. Exact existing worker hashes remain mandatory.
// Hold the existing model preparation lock until the worker verifies and loads the same File snapshot.
import{PINS}from'../prep/core.mjs';
const abort=s=>{if(s?.aborted)throw Error('cancelled')};
export async function withPinnedFiles(names,consumer,{nav=globalThis.navigator,signal}={}){
 if(!Array.isArray(names)||!names.length||names.length>7||new Set(names).size!==names.length||typeof consumer!=='function')throw Error('invalid_stage');
 const pins=names.map(name=>{const x=PINS.find(p=>p.name===name);if(!x)throw Error('unknown_pin');return x});
 if(!nav.storage?.getDirectory||!nav.locks?.request)throw Error('prepared_missing');
 const ordered=[...pins].sort((a,b)=>a.name.localeCompare(b.name,'en'));const files=[];
 async function at(i){
  abort(signal);
  if(i<ordered.length)return nav.locks.request('voice-lab-model:'+ordered[i].name,{mode:'shared',signal},()=>at(i+1));
  let dir;try{dir=await (await nav.storage.getDirectory()).getDirectoryHandle('voice-lab-models-v1',{create:false})}catch(e){if(signal?.aborted)throw Error('cancelled');throw Error('prepared_missing')}
  abort(signal);
  try{for(const pin of pins){let f;try{f=await (await dir.getFileHandle(pin.name,{create:false})).getFile()}catch(e){if(signal?.aborted)throw Error('cancelled');throw Error('prepared_missing')}abort(signal);if(f.name!==pin.name||f.size!==pin.bytes)throw Error('prepared_missing');files.push(f)}
   return await consumer(files)
  }finally{files.length=0}
 }
 return at(0)
}
