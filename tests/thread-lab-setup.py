#!/usr/bin/env python3
"""Reuse the already pinned official proof downloader, with weight-free scope gate first."""
import json, os, pathlib, runpy, sys
m=runpy.run_path("tests/warm-voice-download.py",run_name="thread_lab_pins")
root=pathlib.Path(os.environ["VOICE_PROOF_TEMP"])
root.mkdir(parents=True,exist_ok=True)
if sys.argv[1]=="--packages-only":
 for item in m["PACKAGES"].items():m["package"](item)
 info=json.loads((root/"node_modules/playwright-core/browsers.json").read_text())
 for name in ("chromium","chromium-headless-shell"):
  item=next(x for x in info["browsers"] if x["name"]==name)
  assert item["revision"]=="1248" and item["browserVersion"]=="156.0.8078.4"
 print(json.dumps({"chromium_revision":1248,"verified":True}),flush=True)
elif sys.argv[1]=="--models-only":
 for name,item in m["ASSETS"].items():
  if name!="shruti":m["model"]((name,item))
else:raise RuntimeError("Invalid setup mode")
