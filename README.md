# Voice Companion Protocol and Device Lab

Experimental, synthetic-only encrypted relay transport and a static device readiness diagnostic. This is not an AI companion or a live hosting service. No models, recordings, secret keys, personal information, accounts or paid services are included.

## Run tests

Node 24: `node --test --test-timeout=30000 tests/*.test.mjs`. CI is bounded to five minutes and performs no live hosting, scheduled jobs, external calls or voice inference. Arbitrary byte fixtures are not speech. The relay is a protocol component, not an authenticated web application; a trusted authorization context is mocked. Production needs independently implemented authenticated access and expiry. The local benchmark measures only in-memory protocol ingress, excludes networking and model inference, and is not an end-to-end latency claim.

## Static device lab

Serve `docs/` over loopback for local testing or on a permitted HTTPS static host. Explicit microphone permission permits an eight-second meter check only. The page does not record, send or retain audio and does not simulate AI replies. Model compatibility, licensing, real-device performance, multilingual quality, safety and cost remain separate verification steps. Do not use GitHub Pages as commercial SaaS or Actions as permanent application hosting.

## Optional local ASR experiment

See [experimental source-only local ASR adapter](experiments/local-asr/README.md). It is intentionally not wired into the public device lab, includes no weights/runtime binaries and does not upload audio. Browser performance and real speech quality are not proven.
