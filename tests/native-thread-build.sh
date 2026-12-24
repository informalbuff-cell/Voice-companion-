#!/usr/bin/env bash
# Test-only native telemetry build. No model or source is uploaded; no publishing.
set -euo pipefail
: "${VOICE_PROOF_TEMP:?isolated temp directory required}"
root="$VOICE_PROOF_TEMP/native-build"
source="$root/source"
mkdir -p "$root"
test ! -e "$source"
export GIT_TERMINAL_PROMPT=0
export GIT_CONFIG_NOSYSTEM=1
git clone --filter=blob:none --no-checkout https://github.com/ngxson/wllama.git "$source"
git -C "$source" checkout --detach 334dd6b449006215d73f6597d35143a486aac088
git -C "$source" -c protocol.file.allow=never submodule update --init --recursive --filter=blob:none
test "$(git -C "$source" rev-parse HEAD)" = 334dd6b449006215d73f6597d35143a486aac088
test "$(git -C "$source/llama.cpp" rev-parse HEAD)" = 08c00f2becc85024ef5cb4d705e402bf9a65b0a0
test "$(git -C "$source/llama.cpp" rev-list --count HEAD)" = 13358
test -z "$(git -C "$source" status --porcelain)"
# Single insertion, after actual llama context is obtained; no generation/safety changes.
python3 - "$source" <<'PY'
import pathlib, sys
p=pathlib.Path(sys.argv[1])/"cpp/wllama-context.h"
a=p.read_text()
anchor='    ctx = ctx_server.get_llama_context();\n    model = llama_get_model(ctx);'
assert a.count(anchor)==1
replacement='''    ctx = ctx_server.get_llama_context();
#ifdef __EMSCRIPTEN__
    // Isolated benchmark only: report actual native context getters, no user content.
    fprintf(stderr, "@@INFO@@VOICE_PROOF_NATIVE_CONTEXT n_threads=%d n_threads_batch=%d heap_bytes=%.0f\\n",
            (int)llama_n_threads(ctx), (int)llama_n_threads_batch(ctx),
            EM_ASM_DOUBLE(return HEAP8.length));
#endif
    model = llama_get_model(ctx);'''
p.write_text(a.replace(anchor,replacement))
PY
test "$(git -C "$source" diff --name-only)" = cpp/wllama-context.h
git -C "$source" diff --check
git -C "$source" diff --no-ext-diff --binary > "$root/native-telemetry.patch"
printf '{"stage":"native_source_pins","wllama":"334dd6b449006215d73f6597d35143a486aac088","llama":"08c00f2becc85024ef5cb4d705e402bf9a65b0a0","patchSha256":"%s"}\n' "$(sha256sum "$root/native-telemetry.patch" | cut -d' ' -f1)"
# Exact Dawn package digest from official immutable GitHub release asset.
mkdir -p "$source/build/emdawn"
curl -fsSL --max-time 120 --max-filesize 127930 -o "$root/emdawn.zip" https://github.com/google/dawn/releases/download/v20260317.182325/emdawnwebgpu_pkg-v20260317.182325.zip
test "$(wc -c < "$root/emdawn.zip")" = 127930
printf '%s  %s\n' 8dcae86c630d76b6794b271c6572becba36f4237d132bee121a56638c3d76575 "$root/emdawn.zip" | sha256sum --check --status
unzip -q "$root/emdawn.zip" -d "$source/build/emdawn"
# Official release toolchain; record pulled immutable digest and use digest thereafter.
docker pull emscripten/emsdk:4.0.20
image=$(docker image inspect emscripten/emsdk:4.0.20 --format '{{index .RepoDigests 0}}')
[[ "$image" =~ ^(docker.io/)?emscripten/emsdk@sha256:[a-f0-9]{64}$ ]]
printf '{"stage":"native_toolchain","image":"%s","dawnSha256":"8dcae86c630d76b6794b271c6572becba36f4237d132bee121a56638c3d76575"}\n' "$image"
# Same official main JSPI/release flags (compat intentionally excluded). Build is isolated.
docker run --rm --network none --cpus 4 --memory 12g -v "$source:/source" -w /source "$image" bash -lc '
  set -euo pipefail
  git config --global --add safe.directory /source
  git config --global --add safe.directory /source/llama.cpp
  emcc --version
  cd /source/build
  emcmake cmake .. -DEMSCRIPTEN_SYSTEM_PROCESSOR=wasm -DLLAMA_WASM_MEM64=OFF -DGGML_RPC=ON -DGGML_WEBGPU=ON -DGGML_WEBGPU_JSPI=ON -DEMDAWNWEBGPU_DIR=/source/build/emdawn/emdawnwebgpu_pkg -DWLLAMA_TEST_BACKEND=OFF
  emmake make wllama -j4
'
node "$source/scripts/pack_wasm.js" "$source/build/wllama.wasm" "$root/native-thread.wasm"
test -s "$root/native-thread.wasm"
test "$(wc -c < "$root/native-thread.wasm")" -lt 100000000
# Preserve public upstream licence texts only in temporary test dir.
cp "$source/LICENCE" "$root/WLLAMA-LICENSE"
cp "$source/llama.cpp/LICENSE" "$root/LLAMA-LICENSE"
printf '{"stage":"native_runtime_built","sha256":"%s","bytes":%s,"wllamaNoticeSha256":"%s","llamaNoticeSha256":"%s","bitwiseReproducibility":"not_yet_verified"}\n' "$(sha256sum "$root/native-thread.wasm"|cut -d' ' -f1)" "$(wc -c < "$root/native-thread.wasm")" "$(sha256sum "$root/WLLAMA-LICENSE"|cut -d' ' -f1)" "$(sha256sum "$root/LLAMA-LICENSE"|cut -d' ' -f1)"
