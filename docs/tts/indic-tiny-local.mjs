/* Indic Tiny TTS local adapter, source only; no runtime/model files imported remotely.
 * Port of durations/length_regulate/istft/Euler flow from Indic Tiny TTS ONNX runtime
 * (c) 2026 Sulabh Katiyar, MIT; preserve original LICENSE.md and third-party notices.
 * Model weights copyright/licence: CC BY 4.0; Rasa AI4Bharat; Vocoder Vocos MIT.
 */
export const PINNED_TTS={
 te:{'config.json':'ef321553a2be00d932d2741ed03c83d7fd01901aebe00b4fe6e43bafdaab67e0','onnx_manifest.json':'9279ccdf26a12edbd138388b2ccf5f61237dee1063ed9eff885c76053efd61a6','text_encoder.onnx':'728d9c2529e00d30de480c598369fad24919f83cd0ac44994a64724bbd3e3839','flow_decoder.onnx':'a523c39fe6b5df3a8cc76953fce9572ea6b7d3b8677d9232a4d5968fec75c40d','vocoder.onnx':'44d36238a761750447038895ab194e2378f6f4ba2c2d089a4766fa52810ef353'},
 hi:{'config.json':'7c0710fd9fa97e61c89459616dc3d7168fc051e3ba766497b201ac1a109e077f','onnx_manifest.json':'30ce6bb339f2d27b0aada791c57f4197b2dd9ddd7d710dbcb36eb095bd5f762f','text_encoder.onnx':'38df505ea822800d91a13bdc4a670f81ee964e9e0fe24a705590859fe7cfd08f','flow_decoder.onnx':'923a0472ec4d4c05c43bfc8ea512f8f762cf447b9f6ce1f01043144e1f6d1252','vocoder.onnx':'44d36238a761750447038895ab194e2378f6f4ba2c2d089a4766fa52810ef353'}
};
const f32=Math.fround,GRAPHS=['text_encoder','flow_decoder','vocoder'];
const abortCheck=s=>{if(s?.aborted)throw new DOMException('Cancelled','AbortError')};
export function nativeChunks(text,cfg){
 // Intentional verified subset, NOT the full Indic Tiny textnorm/transliterator.
 if(typeof text!=='string'||!PINNED_TTS[cfg.language]||!cfg.vocab?.symbols?.length)throw Error('Choose a verified Telugu or Hindi voice model.');
 if(/[\r\n\t\u00a0\u200b-\u200f\u202a-\u202e]/u.test(text))throw Error('Use one native-script paragraph (no formatting/control characters).');
 let normalized=text.normalize('NFC').replace(/ +/g,' ').trim();
 // Reject native spelling anomalies that upstream may repair (not silently changed).
 if(/(\p{M})\1/u.test(normalized)||/[\u093e-\u094c]{2}/u.test(normalized)||normalized.includes('\u0c5d'))throw Error('Ambiguous vowel-sign spelling; enter normalized native script.');
 if(cfg.language==='hi'){for(let i=0;i<normalized.length;i++)if(normalized[i]==='\u093c'&&!'कखगजडढफ'.includes(normalized[i-1]||' '))throw Error('Unsupported nukta spelling.');}
 let chars=[...normalized],map=new Map(cfg.vocab.symbols.map((v,i)=>[v,i]));
 if(!chars.length||chars.length>240)throw Error('Use a short native-script utterance (up to 240 characters).');
 const native=cfg.language==='te'?/^[\u0c00-\u0c7f]$/u:/^[\u0900-\u097f]$/u;
 const nativeLetter=c=>native.test(c)&&/^[\p{L}\p{M}]$/u.test(c);
 if(chars.some(c=>![' ','.',',','!','?','।'].includes(c)&&!nativeLetter(c)||!map.has('c:'+c)))throw Error('Native-script-only TTS beta. Mixed English, digits, unsupported punctuation or unknown characters are not spoken; use native Telugu/Hindi text.');
 if(!chars.some(c=>native.test(c)&&/^\p{L}$/u.test(c)))throw Error('No native-script words to speak.');
 let chunks=[],start=0;
 for(let i=1;i<chars.length;i++)if(chars[i]===' '&&['।','?','!','.'].includes(chars[i-1])){chunks.push(chars.slice(start,i).join(''));start=i+1}
 chunks.push(chars.slice(start).join(''));
 if(chunks.length>3||chunks.some(c=>[...c].length>120||![...c].some(x=>native.test(x)&&/^\p{L}$/u.test(x))))throw Error('Short phrases only (up to 3 utterances, 120 characters each).');
 return chunks.map(t=>{const ids=[...t].map(c=>map.get('c:'+c));return {text:t,ids:cfg.vocab.add_blank?[0,...ids.flatMap(i=>[i,0])]:ids}});
}
export function durationFrames(logw,scale,multiple=2,maxFrames=1400){
 if(!Number.isFinite(scale)||scale<=0||!Number.isInteger(multiple)||multiple<1||logw.length<1)throw Error('Invalid duration input');
 const w=new Float32Array(logw.length);let sum=0;
 for(let i=0;i<logw.length;i++){w[i]=f32(Math.ceil(f32(Math.exp(logw[i])))*f32(scale));if(!Number.isFinite(w[i])||w[i]<0)throw Error('Model produced invalid duration');sum+=w[i]}
 let y=Math.trunc(Math.max(f32(sum),1)),pad=Math.ceil(y/multiple)*multiple;
 if(y<2||pad>maxFrames)throw Error('Utterance duration outside the bounded browser test.');
 return {w,y,pad};
}
export function lengthRegulate(muX,w,y,pad,channels=100){
 if(muX.length!==channels*w.length)throw Error('Unexpected text-encoder shape');
 let cum=0;const ends=new Float32Array(w.length);
 for(let i=0;i<w.length;i++){cum+=w[i];ends[i]=f32(cum)}
 const mu=new Float32Array(channels*pad),mask=new Float32Array(pad);let token=0;
 for(let j=0;j<pad;j++){
  while(token<w.length&&ends[token]<=j)token++;
  if(j>=y||token>=w.length)continue;
  mask[j]=1;for(let c=0;c<channels;c++)mu[c*pad+j]=muX[c*w.length+token];
 }
 return {mu,mask};
}
function ifft(re,im){
 const n=re.length;
 for(let i=1,j=0;i<n;i++){let bit=n>>1;while(j&bit){j^=bit;bit>>=1}j^=bit;if(i<j){[re[i],re[j]]=[re[j],re[i]];[im[i],im[j]]=[im[j],im[i]]}}
 for(let len=2;len<=n;len<<=1){
  const ang=2*Math.PI/len,wr=Math.cos(ang),wi=Math.sin(ang);
  for(let k=0;k<n;k+=len){let ur=1,ui=0;for(let j=0;j<len/2;j++){let a=k+j,b=a+len/2,vr=re[b]*ur-im[b]*ui,vi=re[b]*ui+im[b]*ur;re[b]=re[a]-vr;im[b]=im[a]-vi;re[a]+=vr;im[a]+=vi;let nr=ur*wr-ui*wi;ui=ur*wi+ui*wr;ur=nr}}
 }
 for(let i=0;i<n;i++)re[i]/=n;
}
export function vocosIstft(real,imag,frames,n=1024,hop=256,padding='center'){
 const bins=n/2+1;if(!Number.isInteger(frames)||frames<2||frames>1400||n!==1024||hop!==256||real.length!==bins*frames||imag.length!==real.length||padding!=='center')throw Error('Invalid bounded Vocos spectrum');
 const total=n+hop*(frames-1),win=Float64Array.from({length:n},(_,i)=>.5-.5*Math.cos(2*Math.PI*i/n)),wave=new Float64Array(total),env=new Float64Array(total),re=new Float64Array(n),im=new Float64Array(n);
 for(let t=0;t<frames;t++){
  re.fill(0);im.fill(0);
  for(let b=0;b<bins;b++){re[b]=real[b*frames+t];im[b]=imag[b*frames+t];if(b>0&&b<n/2){re[n-b]=re[b];im[n-b]=-im[b]}}
  im[0]=im[n/2]=0;ifft(re,im);
  for(let j=0;j<n;j++){const p=t*hop+j;wave[p]+=re[j]*win[j];env[p]+=win[j]*win[j]}
 }
 const pad=n/2,pcm=new Float32Array(total-2*pad);
 for(let i=0;i<pcm.length;i++){const p=i+pad;if(env[p]<1e-11||!Number.isFinite(wave[p]))throw Error('Invalid Vocos overlap-add');pcm[i]=wave[p]/env[p]}
 return pcm;
}
function gaussian(n,seed){
 let x=seed>>>0||1,spare=null;const u=()=>{x^=x<<13;x^=x>>>17;x^=x<<5;return ((x>>>0)+.5)/4294967296},a=new Float32Array(n);
 for(let i=0;i<n;i++){if(spare!=null){a[i]=spare;spare=null;continue}const r=Math.sqrt(-2*Math.log(u())),theta=2*Math.PI*u();a[i]=r*Math.cos(theta);spare=r*Math.sin(theta)}return a;
}
async function verifyFile(file,expected,maxBytes){
 if(!file||typeof file.arrayBuffer!=='function'||file.size>maxBytes||!globalThis.crypto?.subtle)throw Error('Select local pinned model files in a secure WebCrypto browser');
 const bytes=new Uint8Array(await file.arrayBuffer());const hash=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),x=>x.toString(16).padStart(2,'0')).join('');
 if(hash!==expected)throw Error('Model file hash does not match the verified release: '+file.name);
 return bytes;
}
export async function loadIndicTiny({ort,language,files,signal,onProgress=()=>{}}){
 // files: iterable of user-selected File objects from ONE approved model directory.
 // Caller imports pinned ORT Web WASM runtime from vetted local assets and configures
 // wasmPaths to that exact local version. Never fetch runtime/model files here.
 if(!PINNED_TTS[language]||!ort?.InferenceSession?.create||!ort.Tensor)throw Error('Pinned ONNX Runtime Web WASM and a verified Telugu/Hindi model are required');
 ort.env.wasm.numThreads=1;ort.env.wasm.proxy=false;
 const expected=PINNED_TTS[language],map=new Map();
 for(const file of files){if(!Object.hasOwn(expected,file.name))continue;if(map.has(file.name))throw Error('Select just one language model directory');map.set(file.name,file)}
 if(map.size!==Object.keys(expected).length)throw Error('Select config.json, onnx_manifest.json and the three ONNX graphs');
 abortCheck(signal);
 const cfg=JSON.parse(new TextDecoder().decode(await verifyFile(map.get('config.json'),expected['config.json'],65536)));
 const manifest=JSON.parse(new TextDecoder().decode(await verifyFile(map.get('onnx_manifest.json'),expected['onnx_manifest.json'],65536)));
 if(cfg.language!==language||cfg.sample_rate!==24000||cfg.model_cfg?.n_feats!==100||cfg.synthesis?.n_timesteps!==4||manifest.opset!==18||manifest.frame_multiple!==2||cfg.vocoder?.head?.n_fft!==1024||cfg.vocoder?.head?.hop_length!==256||cfg.vocoder?.head?.padding!=='center')throw Error('Model config is outside this validated graph contract');
 const sessions={};
 try{
  for(const g of GRAPHS){abortCheck(signal);const name=g+'.onnx';onProgress('Verifying '+name);const bytes=await verifyFile(map.get(name),expected[name],64*1024*1024);abortCheck(signal);onProgress('Loading '+name);sessions[g]=await ort.InferenceSession.create(bytes,{executionProviders:['wasm'],graphOptimizationLevel:'all'});abortCheck(signal)}
 }catch(e){await Promise.allSettled(Object.values(sessions).map(x=>x.release?.()));throw e}
 function tf(a,d){return new ort.Tensor('float32',a,d)}
 function ti(a,d){return new ort.Tensor('int64',BigInt64Array.from(a,BigInt),d)}
 let busy=false,closed=false;
 async function synthChunk(ids,voice,seed,signal,speed){
  abortCheck(signal);const spk=cfg.voices[voice],speaker=cfg.ids?.speakers?.[spk],style=cfg.ids?.styles?.[cfg.synthesis.style];
  if(!['female','male'].includes(voice)||!Number.isInteger(speaker)||!Number.isInteger(style))throw Error('Voice unavailable in pinned model');
  const enc=await sessions.text_encoder.run({tokens:ti(ids,[1,ids.length]),token_lengths:ti([ids.length],[1]),language:ti([cfg.ids.language],[1]),speaker:ti([speaker],[1]),style:ti([style],[1])});
  abortCheck(signal);const {w,y,pad}=durationFrames(enc.logw.data,(cfg.synthesis.length_scale[spk]||1)/speed);
  const {mu,mask}=lengthRegulate(enc.mu_x.data,w,y,pad);let x=gaussian(100*pad,seed),cond=enc.cond;
  for(let i=0;i<x.length;i++)x[i]=f32(x[i]*f32(cfg.synthesis.temperature));
  const mt=tf(mask,[1,1,pad]),mut=tf(mu,[1,100,pad]);
  try{
   for(let step=0;step<4;step++){
    abortCheck(signal);const xt=tf(x,[1,100,pad]),tt=tf(Float32Array.of(step*.25),[1]);
    let out;try{out=await sessions.flow_decoder.run({x:xt,mask:mt,mu:mut,t:tt,cond});
    abortCheck(signal);const v=out.v.data;if(v.length!==x.length)throw Error('Unexpected flow graph output');
    for(let i=0;i<x.length;i++)x[i]=f32(x[i]+f32(.25*v[i]))
    }finally{out?.v?.dispose?.();xt.dispose?.();tt.dispose?.()}
   }
   const mel=new Float32Array(100*y),[mean,std]=cfg.mel_stats.map(f32);
   for(let c=0;c<100;c++)for(let i=0;i<y;i++)mel[c*y+i]=f32(f32(x[c*pad+i]*std)+mean);
   const m=tf(mel,[1,100,y]);let out;try{
   out=await sessions.vocoder.run({mel:m});abortCheck(signal);
   const frames=out.real.dims[2];if(frames!==y||out.imag.dims[2]!==frames)throw Error('Unexpected Vocos output shape');
   const pcm=vocosIstft(out.real.data,out.imag.data,frames);for(let i=0;i<pcm.length;i++)pcm[i]=Math.max(-1,Math.min(1,pcm[i]));return pcm
   }finally{out?.real?.dispose?.();out?.imag?.dispose?.();m.dispose?.()}
  }finally{mt.dispose?.();mut.dispose?.();Object.values(enc).forEach(t=>t.dispose?.())}
 }
 return {language,sampleRate:24000,voices:['female','male'],async synthesize(text,{voice='female',speed=1,signal,seed}={}){
  if(closed||busy)throw Error('TTS unavailable or busy');if(!Number.isFinite(speed)||speed<.8||speed>1.25)throw Error('Browser test speed must be 0.8–1.25');
  const chunks=nativeChunks(text,cfg),pieces=[];busy=true;const start=performance.now();let total=0;try{
   for(let i=0;i<chunks.length;i++){abortCheck(signal);const rng=seed==null?crypto.getRandomValues(new Uint32Array(1))[0]:(seed+i)>>>0;const pcm=await synthChunk(chunks[i].ids,voice,rng,signal,speed);pieces.push(pcm);total+=pcm.length}
   const pause=Math.round(cfg.synthesis.sentence_pause_s*24000);const out=new Float32Array(total+pause*(pieces.length-1));let offset=0;for(const pcm of pieces){out.set(pcm,offset);offset+=pcm.length+pause}abortCheck(signal);return {pcm:out,sampleRate:24000,language,voice,wallMs:performance.now()-start};
  }finally{busy=false}
 },async close(){if(busy)throw Error('Cancel and wait for the current TTS phrase before closing');if(closed)return;closed=true;await Promise.allSettled(Object.values(sessions).map(x=>x.release?.()))}};
}
