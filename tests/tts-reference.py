import sys,pathlib,json,time,base64,numpy as np
base=pathlib.Path(sys.argv[1]) if len(sys.argv)>1 else pathlib.Path("models");sys.path.insert(0,str(base/"indic-tiny-te"))
from indic_tiny_tts import TinyTTSOnnx
from indic_tiny_tts.export.onnx_infer import durations,length_regulate,istft
def b(a):return base64.b64encode(np.asarray(a,dtype="<f4").tobytes()).decode()
samples={
"te":["నమస్కారం.","మీరు ఎలా ఉన్నారు?","ఈ రోజు మీకు ఎలా అనిపించింది?","అవును, నేను వింటున్నాను.","మీరు చెప్పింది అర్థమైంది.","సరే! మనం మాట్లాడుకుందాం.","నాకు కొంచెం బాధగా ఉంది.","మీరు   బాగున్నారా?","నేను మీతో ఉన్నాను."],
"hi":["नमस्ते।","आप कैसे हैं?","आज आपको कैसा लगा?","हाँ, मैं सुन रहा हूँ।","आपकी बात समझ आई।","ठीक है! चलिए बात करते हैं।","मुझे थोड़ा दुख है।","आप   कैसे हैं?"]}
for lang,examples in samples.items():
 t=TinyTTSOnnx(base/("indic-tiny-"+lang),threads=2);cfg=t.config
 toks=[{"text":s,"chunks":[{"text":c,"ids":t._ids(c)} for c in t._chunks(t.normalize(s))]} for s in examples]
 print(json.dumps({"kind":"token","lang":lang,"cfg":cfg,"examples":toks},ensure_ascii=False),flush=True)
 for voice,text in [("female",examples[1]),("male",examples[0])]:
  t0=time.perf_counter();spk=cfg["voices"][voice];ids=t._ids(t._chunks(t.normalize(text))[0]);scale=cfg["synthesis"]["length_scale"][spk]
  enc=t.encode(ids,spk);w,y,pad=durations(enc["logw"][0,0],scale,2);mu,mask=length_regulate(enc["mu_x"][0],w,y,pad)
  noise=np.random.default_rng(123).standard_normal((1,100,pad),dtype=np.float32)*np.float32(t.temperature)
  dec=t.decode(mu,mask,enc["cond"],noise)[:,:,:y];mel=dec*t.mel_std+t.mel_mean
  rr,ii=t.sessions["vocoder"].run(None,{"mel":mel.astype(np.float32)})
  pcm=istft(rr[0],ii[0],t.n_fft,t.hop,t.padding)
  print(json.dumps({"kind":"audio","lang":lang,"voice":voice,"source":text,"scale":scale,"logw":b(enc["logw"][0,0]),"mu_x":b(enc["mu_x"][0]),"w":b(w),"y":y,"pad":pad,"mu":b(mu),"mask":b(mask),"real":b(rr),"imag":b(ii),"frames":rr.shape[-1],"pcm":b(pcm),"native_wall_ms":(time.perf_counter()-t0)*1000},ensure_ascii=False),flush=True)
 del t
