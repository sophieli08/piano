#!/bin/sh
# Build pdf2music as a standalone browser worker with its own pinned dependencies.
set -eu
revision=6ccbbd6f0c97fb28795547093c38102d311d0f21
root=$(pwd)
output="$root/public/pdf-reader"
if command -v sha256sum >/dev/null 2>&1; then
  checksum() { sha256sum "$@"; }
else
  checksum() { shasum -a 256 "$@"; }
fi
build_id=$(cat "$0" scripts/pdf-worker.patch scripts/engraved-score.mjs scripts/opus-score.mjs scripts/score-quality.mjs | checksum | cut -d ' ' -f 1)
if [ -f "$output/build-id" ] && [ "$(cat "$output/build-id")" = "$build_id" ]; then exit 0; fi
cache="$root/node_modules/.cache/piano-pdf/$revision"
mkdir -p "$cache" "$output/models"
cd "$cache"

download() {
  url=$1 file=$2 hash=$3
  if [ -f "$file" ] && echo "$hash  $file" | checksum -c - >/dev/null 2>&1; then return; fi
  curl -fsSL --retry 3 "$url" -o "$file.part"
  echo "$hash  $file.part" | checksum -c -
  mv "$file.part" "$file"
}

download "https://codeload.github.com/pllopis/pdf2music/tar.gz/$revision" reader.tar.gz 738f88a1ff4f664e7ba0cfcee0d9b6c2d14486a526f2c721377d7f41020f8a5a
tar -xzf reader.tar.gz
cd "pdf2music-$revision"
git apply "$root/scripts/pdf-worker.patch"
cd webapp
cp "$root/scripts/engraved-score.mjs" "$root/scripts/opus-score.mjs" "$root/scripts/score-quality.mjs" src/worker/
npm ci --include=dev --no-audit --no-fund
cat > worker.config.mjs <<'CONFIG'
export default {
  base: "/piano/pdf-reader/",
  resolve: {
    alias: [{ find: /^onnxruntime-web$/, replacement: "onnxruntime-web/wasm" }],
    conditions: ["onnxruntime-web-use-extern-wasm", "browser", "module", "production"],
  },
  build: {
    target: "esnext",
    modulePreload: false,
    rollupOptions: { input: "src/worker/worker.ts", output: { entryFileNames: "reader.js" } }
  }
};
CONFIG
VITE_MODEL_BASE_URL=/piano/pdf-reader/models/ ./node_modules/.bin/vite build --config worker.config.mjs
cp -R dist/. "$output"
cp -R node_modules/pdfjs-dist/standard_fonts "$output/"
tar -czf "$output/reader-source.tar.gz" -C "$cache" --exclude=node_modules --exclude=dist "pdf2music-$revision"
download https://www.gnu.org/licenses/agpl-3.0.txt "$output/COPYING.txt" 0d96a4ff68ad6d4b6f1f30f713b18d5184912ba8dd389f86aa7710db079abcb0

release=https://github.com/liebharc/homr/releases/download/onnx_checkpoints
transformer=pytorch_model_396-f6feedb42ff90087d898b0941a55d040fa6b2903
model() { download "$release/$1.zip" "$output/models/$1.zip" "$2"; }
model segnet_308-3296ccd40960f90ca6ab9c035cca945675d30a0f 1d4277354a8397a6830ef1279232e6d989c2d254b7451525e53ff3d3754b1f70
model "encoder_$transformer" 9d9bc44da68c1180c85173d739edb2d703d90c0dbbdfadc9ebf6636685a5489b
model "decoder_$transformer" 0a2f023e1ecf41f5f969f2ed4ef80c050ce29a4996c6655056cf36c6104677e8
echo "$build_id" > "$output/build-id"
