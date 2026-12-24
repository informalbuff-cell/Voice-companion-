/* Narrow experimental service worker. No cache, credentials, prompt or audio storage. */
const scope=new URL(self.registration.scope);
self.addEventListener('fetch',event=>{
 const req=event.request;
 let url;try{url=new URL(req.url)}catch{return}
 if(req.method!=='GET'||url.origin!==scope.origin||!url.pathname.startsWith(scope.pathname))return;
 // Only this lab's static resources/navigation; do not modify sibling paths or external responses.
 event.respondWith((async()=>{
   const response=await fetch(req,{cache:'no-store',redirect:'error'});
   if(!response.ok||response.type==='opaque')return response;
   const final=new URL(response.url);if(final.origin!==scope.origin||!final.pathname.startsWith(scope.pathname))return response;
   const headers=new Headers(response.headers);
   headers.set('Cross-Origin-Opener-Policy','same-origin');
   headers.set('Cross-Origin-Embedder-Policy','require-corp');
   headers.set('Cross-Origin-Resource-Policy','same-origin');
   headers.set('Cache-Control','no-store');
   return new Response(response.body,{status:response.status,statusText:response.statusText,headers});
 })());
});
