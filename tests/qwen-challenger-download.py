#!/usr/bin/env python3
"""One-time public model/runtime fixture setup for GitHub browser proof only.
All downloads are pinned official immutable releases and verified before browser use.
No logs with redirect URLs, no credentials, no cache, no artifacts.
"""
import base64, concurrent.futures, hashlib, json, os, pathlib, shutil, tarfile, time
import urllib.request, urllib.error, urllib.parse
ROOT=pathlib.Path(os.environ["VOICE_PROOF_TEMP"]).resolve()
MODEL=ROOT/"models"
ASSETS={
 "dhir":("https://huggingface.co/dassomnath/Dhir-2B-GGUF/resolve/580edf584d5b4042ca3dd75814b1d29ab7b6d7d0/dhir-2b-Q4_K_M.gguf",1286600224,"96ab1fb0237c73b06d0a5c952b97e3d33091bd218df3c382b80225cdbfc40b54","dhir.gguf"),
 "shruti":("https://huggingface.co/udgamlabs/shruti-telugu/resolve/a048972e06043f1f569c00e01f54481a88580436/shruti-telugu.cact",29742633,"197166720f32163bc2102ebf9dc0374d51ec9928175649071da92d943cca0d9e","shruti-telugu.cact"),
}
TTS_BASE="https://huggingface.co/sulabhkatiyar/indic-tiny-tts-telugu/resolve/135ea08dcf0ecae4c6df164598e9cc1d3091fbc4/"
ASSETS.update({
 "tts_config":(TTS_BASE+"config.json",3216,"ef321553a2be00d932d2741ed03c83d7fd01901aebe00b4fe6e43bafdaab67e0","tts/config.json"),
 "tts_manifest":(TTS_BASE+"onnx/onnx_manifest.json",3114,"9279ccdf26a12edbd138388b2ccf5f61237dee1063ed9eff885c76053efd61a6","tts/onnx_manifest.json"),
 "tts_encoder":(TTS_BASE+"onnx/text_encoder.onnx",17692254,"728d9c2529e00d30de480c598369fad24919f83cd0ac44994a64724bbd3e3839","tts/text_encoder.onnx"),
 "tts_flow":(TTS_BASE+"onnx/flow_decoder.onnx",19169253,"a523c39fe6b5df3a8cc76953fce9572ea6b7d3b8677d9232a4d5968fec75c40d","tts/flow_decoder.onnx"),
 "tts_vocoder":(TTS_BASE+"onnx/vocoder.onnx",54150036,"44d36238a761750447038895ab194e2378f6f4ba2c2d089a4766fa52810ef353","tts/vocoder.onnx"),
})
PACKAGES={
 "playwright":("https://registry.npmjs.org/playwright/-/playwright-1.64.1.tgz","HCrVhHr5QQuwYoswEUGTb7gGp522yflbv/ST8nF4sFWGuLjQCt17Q/EubpGGSNKYn1tsTCPZxqHhHCfVURu7UA=="),
 "playwright-core":("https://registry.npmjs.org/playwright-core/-/playwright-core-1.64.1.tgz","BC4s8y6SEVA6Q1rSxZTto8hI1KUI3xXlHGZgvGqP4IqPdI/a6FX9H29IDNz7vKo9l21b6LfYosScPL6M3xxyDQ==")
}
class SecureRedirect(urllib.request.HTTPRedirectHandler):
 def redirect_request(self,req,fp,code,msg,headers,newurl):
  parts=urllib.parse.urlsplit(newurl)
  if parts.scheme!="https" or not parts.hostname or parts.username or parts.password:raise RuntimeError("unsafe redirect")
  if req.full_url.startswith("https://registry.npmjs.org/") and parts.hostname!="registry.npmjs.org":raise RuntimeError("unexpected package redirect")
  # HF's signed storage/CDN redirect is public, with no credential headers. Final bytes must match immutable SHA.
  return super().redirect_request(req,fp,code,msg,headers,newurl)
def transfer(url,dest,limit,algorithm,expected,deadline=600,exact=None):
 dest.parent.mkdir(parents=True,exist_ok=True)
 h=hashlib.new(algorithm);n=0;start=time.monotonic()
 request=urllib.request.Request(url,headers={"User-Agent":"VoiceCompanion-browser-proof/1.0"})
 try:
  with urllib.request.build_opener(SecureRedirect()).open(request,timeout=45) as response,dest.open("xb") as output:
   while True:
    if time.monotonic()-start>deadline:raise RuntimeError("download deadline")
    b=response.read(1024*1024)
    if not b:break
    n+=len(b)
    if n>limit:raise RuntimeError("asset exceeds pinned cap")
    h.update(b);output.write(b)
  digest=h.hexdigest() if algorithm=="sha256" else base64.b64encode(h.digest()).decode()
  if digest!=expected or (exact is not None and n!=exact):raise RuntimeError("asset hash or size mismatch")
  return n
 except Exception:
  dest.unlink(missing_ok=True);raise
def model(item):
 name,(url,size,sha,rel)=item
 try:
  n=transfer(url,MODEL/rel,size,"sha256",sha,exact=size)
  print(json.dumps({"asset":name,"bytes":n,"verified":True}),flush=True)
 except Exception as e:
  print(json.dumps({"asset":name,"verified":False,"error_type":type(e).__name__}),flush=True)
  raise RuntimeError("pinned model unavailable") from None
def package(item):
 name,(url,sha)=item;archive=ROOT/(name+".tgz")
 try:
  n=transfer(url,archive,25*1024*1024,"sha512",sha,deadline=180)
  tmp=ROOT/(name+"-extract");tmp.mkdir()
  with tarfile.open(archive) as t:
   members=t.getmembers()
   if any(not m.name.startswith("package/") and m.name!="package" for m in members):raise RuntimeError("unexpected package layout")
   t.extractall(tmp,filter="data")
  dest=ROOT/"node_modules"/name;dest.parent.mkdir(parents=True,exist_ok=True);(tmp/"package").rename(dest);tmp.rmdir()
  archive.unlink()
  print(json.dumps({"package":name,"bytes":n,"verified":True}),flush=True)
 except Exception as e:
  print(json.dumps({"package":name,"verified":False,"error_type":type(e).__name__}),flush=True)
  raise RuntimeError("pinned package unavailable") from None
if __name__=="__main__":
 ROOT.mkdir(parents=True,exist_ok=True)
 with concurrent.futures.ThreadPoolExecutor(max_workers=3) as pool:
  for _ in pool.map(package,PACKAGES.items()):pass
 # Check browser pin in the exact verified package before invoking installer.
 info=json.loads((ROOT/"node_modules/playwright-core/browsers.json").read_text())
 for name in ("chromium","chromium-headless-shell"):
  item=next(x for x in info["browsers"] if x["name"]==name)
  assert item["revision"]=="1248" and item["browserVersion"]=="156.0.8078.4"
 print(json.dumps({"chromium_revision":1248,"verified":True}),flush=True)
 with concurrent.futures.ThreadPoolExecutor(max_workers=3) as pool:
  for _ in pool.map(model,[("dhir",ASSETS["dhir"]),("qwen",("https://huggingface.co/ggml-org/Qwen3-1.7B-GGUF/resolve/daeb8e2d528a760970442092f6bf1e55c3b659eb/Qwen3-1.7B-Q4_K_M.gguf",1282439264,"d2387ca2dbfee2ffabce7120d3770dadca0b293052bc2f0e138fdc940d9bc7b5","qwen.gguf"))]):pass
