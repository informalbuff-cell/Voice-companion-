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
 "qwen":("https://huggingface.co/ggml-org/Qwen3.5-0.8B-GGUF/resolve/9447f74101aeb4e93621884dfa36ee8effb8831b/Qwen3.5-0.8B-Q4_0.gguf",563036064,"57d1997790d1744fba5b40a7317df71ea5e2acee28c47e78f0cce39c0703f8cf","qwen.gguf")
}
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
  for _ in pool.map(model,ASSETS.items()):pass
