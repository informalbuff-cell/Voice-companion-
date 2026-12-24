// Browser WebCrypto candidate. Each utterance gets a fresh AES key and turn id.
// All encrypted frame metadata is authenticated as associated data.
const enc=new TextEncoder(),dec=new TextDecoder();
const b64=a=>{let s='';const b=new Uint8Array(a);for(let i=0;i<b.length;i+=8192)s+=String.fromCharCode(...b.subarray(i,i+8192));return btoa(s)};
const unb=s=>Uint8Array.from(atob(s),x=>x.charCodeAt(0));
const aad=(id,dir,seq,final)=>enc.encode('voice-stream-v1:'+id+':'+dir+':'+seq+':'+Number(final));
export function makeUuid(){if(typeof crypto.randomUUID==="function")return crypto.randomUUID();const a=crypto.getRandomValues(new Uint8Array(16));a[6]=(a[6]&15)|64;a[8]=(a[8]&63)|128;const h=Array.from(a,b=>b.toString(16).padStart(2,"0")).join("");return h.slice(0,8)+"-"+h.slice(8,12)+"-"+h.slice(12,16)+"-"+h.slice(16,20)+"-"+h.slice(20)}
export async function createTurn(publicKey){
 const rsa=await crypto.subtle.importKey('spki',unb(publicKey),{name:'RSA-OAEP',hash:'SHA-256'},false,['encrypt']);
 if(rsa.algorithm.modulusLength<2048)throw Error('Invalid voice worker key');
 const key=await crypto.subtle.generateKey({name:'AES-GCM',length:256},true,['encrypt','decrypt']);
 const wrapped_key=b64(await crypto.subtle.encrypt({name:'RSA-OAEP'},rsa,await crypto.subtle.exportKey('raw',key)));
 const id=makeUuid();
 return {id,wrapped_key,key}
}
export async function seal({id,key},dir,seq,final,data){
 const iv=crypto.getRandomValues(new Uint8Array(12));
 const ciphertext=await crypto.subtle.encrypt({name:'AES-GCM',iv,additionalData:aad(id,dir,seq,final)},key,enc.encode(JSON.stringify(data)));
 return {id,seq,final,iv:b64(iv),ciphertext:b64(ciphertext)}
}
export async function open({id,key},dir,frame){
 const raw=await crypto.subtle.decrypt({name:'AES-GCM',iv:unb(frame.iv),additionalData:aad(id,dir,frame.seq,!!frame.final)},key,unb(frame.ciphertext));
 return JSON.parse(dec.decode(raw))
}
export {b64,unb};
