# Voice Companion Protocol and Device Lab

Experimental, synthetic-only encrypted relay transport and a static device readiness diagnostic. This is not an AI companion or a live hosting service. No models, recordings, secret keys, personal information, accounts or paid services are included.

## Run tests

Node 24: `node --test --test-timeout=30000 tests/*.test.mjs`. CI is bounded to five minutes and performs no live hosting, scheduled jobs, external calls or voice inference. Arbitrary byte fixtures are not speech. The relay is a protocol component, not an authenticated web application; a trusted authorization context is mocked. Production needs independently implemented authenticated access and expiry. The local benchmark measures only in-memory protocol ingress, excludes networking and model inference, and is not an end-to-end latency claim.

## Static device lab

Serve `docs/` over loopback for local testing or on a permitted HTTPS static host. Explicit microphone permission permits an eight-second meter check only. The page does not record, send or retain audio and does not simulate AI replies. Model compatibility, licensing, real-device performance, multilingual quality, safety and cost remain separate verification steps. Do not use GitHub Pages as commercial SaaS or Actions as permanent application hosting.

## Optional local ASR experiment

See [experimental source-only local ASR adapter](experiments/local-asr/README.md). It is intentionally not wired into the public device lab, includes no weights/runtime binaries and does not upload audio. Browser performance and real speech quality are not proven.

## Static local speech recognition beta

The optional [ASR-only page](docs/asr/index.html) has a local model file picker, explicit microphone consent, bounded capture, local transcript display and clear/release controls. It includes the verified public Apache-2.0 WASM runtime, not model weights. Selecting the model never uploads it. The page sends neither audio nor text to a backend; it does not generate replies. Optional partial captions remain experimental and can be slower than endpoint recognition. Node tests exercise lifecycle and real WASM runtime initialization; real physical-browser performance is unverified. GitHub Pages deployment is not automatic.

## Fixed-fixture local LLM beta

The experimental [local text lab](docs/conversation/index.html) uses exact integrity-verified public wllama 4.1.0 and hash-wasm 4.12.0 runtime assets, and a separately selected pinned local Dhīr GGUF file. It accepts only seven predefined ordinary synthetic phrases in Telugu, Hindi and English. No microphone, voice generation, arbitrary prompts, model weights, backend or external fallback. CI checks fixture gating, worker cancellation, hashing and actual WASM compilation/import; real browser model generation and safety remain unverified. Not a live companion.

## Local single-phrase voice chain

[Unified Telugu fixture lab](docs/unified/) requires three locally selected verified models and explicit microphone consent. It processes one ordinary fixed phrase only; no general conversation or true realtime claim. Native Telugu responses only, male/female TTS, local audio playback, cancellation and ratings-only feedback. No uploads, model files or user transcripts. Real browser proof is a separate bounded workflow.
