# Source-only local ASR experiment
This is an isolated research candidate, not part of the public device lab and not deployed. Real CPU WASM inference was verified privately on synthetic fixtures. It was not consistently realtime; endpoint recognition took several seconds and streaming could accumulate substantial backlog. It is inappropriate to present this as a fast companion. Mobile browser performance, microphone behavior, and full conversation safety are unverified.

The original implementation uses the official Udgam Shruti browser example at [pinned revision 93e843a](https://github.com/udgamlabs/shruti/tree/93e843aeb032026fd3d3614c8624e64feb164dbf/examples/browser). The source-only adapter in this folder does **not** include third-party model weights, recordings, WASM binaries, private fixtures, or any deployment credentials.

## Reproduce adapter mocks
```
node experiments/local-asr/test-local.js
```
Mock tests confirm bounded buffering, endpoint local path, stale response cancellation, overload downgrade and integrity verification. They do not test speech recognition or browser hardware.

## Optional private local setup
Obtain upstream `needle.js` and `needle.wasm` from the same pinned example; place them in the ignored local `needle/` directory only. Verify exact sizes/checksums:
- needle.js (62,082 bytes): SHA-256 a675c66f506a1b6f922d852c0cc0b82a843ce9d0fab6a80a408106f516df126f
- needle.wasm (929,785 bytes): SHA-256 a6f87da3e7a9e83c13982979f115cf0afa4b1a63641e58f31aa87dec8afd13d2
- [Shruti Telugu model](https://huggingface.co/udgamlabs/shruti-telugu/tree/a048972e06043f1f569c00e01f54481a88580436) (29,742,633 bytes): SHA-256 197166720f32163bc2102ebf9dc0374d51ec9928175649071da92d943cca0d9e. The worker accepts the pinned model from a local File selection, not an upload. Third-party attribution/license notices are included. Preserve them when redistributing applicable public dependencies.

The runtime and worker must be served same-origin over a secure context; narrowly scoped no-network policy and WASM compilation support are necessary. The code has no relay/network upload: the worker fetches only the same-origin WASM runtime, processes microphone-derived PCM in memory, and returns text. A future companion integration must give explicit separate consent before sending final text to any backend, enforce safety and authorization independently, discard stale generation results, cancel on mute/End/hidden pages, and never silently fall back to audio upload. Do not add these experimental assets to the public static device lab before real browser testing.

No live hosting, publishing, model inference, private data, or network audio is performed by this repository's CI.
