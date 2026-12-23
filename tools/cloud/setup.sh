#!/usr/bin/env bash
# THE CLOUD TEST BOX (Linux): what build.sh, the four test nodes and the browser probes need. Idempotent.
#   tools/cloud/setup.sh            then   source "$CW_HOME/env.sh"
# Versions are the ones the Mac runs (12-23): rust from rust-toolchain.toml, wasm-bindgen 0.2.128, binaryen 125,
# freenet 0.2.146 (auto-update off; 0.2.147 loses streamed PUTs), node 26, playwright-core 1.62.1.
set -euo pipefail
here=$(cd "$(dirname "$0")" && pwd); tree=$(cd "$here/../.." && pwd)
CW_HOME=${CW_HOME:-$HOME/cw}; mkdir -p "$CW_HOME/bin"
arch=$(uname -m)   # x86_64 | aarch64

command -v rustup > /dev/null || curl -sSf https://sh.rustup.rs | sh -s -- -y --default-toolchain none
. "$HOME/.cargo/env"
(cd "$tree" && rustup show active-toolchain)          # installs the pinned toolchain + wasm32 target
cargo install --locked wasm-bindgen-cli --version 0.2.128
cargo install --locked freenet --version 0.2.146
# (build.sh strips the delegate with it; the Mac's version is not recorded: this one is the box's.)
cargo install --locked wasm-tools --version 1.264.0
if ! "$CW_HOME/bin/wasm-opt" --version 2> /dev/null | grep -q 'version 125'; then
  curl -sSfL "https://github.com/WebAssembly/binaryen/releases/download/version_125/binaryen-version_125-$arch-linux.tar.gz" | tar -xz -C "$CW_HOME"
  ln -sf "$CW_HOME/binaryen-version_125/bin/wasm-opt" "$CW_HOME/bin/wasm-opt"
fi

if ! node --version 2> /dev/null | grep -q '^v26'; then
  n=$( [ "$arch" = aarch64 ] && echo arm64 || echo x64 )
  v=$(curl -sSf https://nodejs.org/dist/index.json | grep -oE '"v26\.[0-9]+\.[0-9]+"' | awk 'NR == 1' | tr -d '"')   # (awk reads to the end: `head` breaks the pipe under pipefail)
  curl -sSfL "https://nodejs.org/dist/$v/node-$v-linux-$n.tar.xz" | tar -xJ -C "$CW_HOME"
  ln -sf "$CW_HOME/node-$v-linux-$n/bin/"* "$CW_HOME/bin/"
fi
export PATH="$CW_HOME/bin:$PATH"
[ -d "$CW_HOME/pw/node_modules/playwright-core" ] || npm install --silent --prefix "$CW_HOME/pw" playwright-core@1.62.1
# CHROME: one the image brings is used as it is (a cloud box's network may refuse playwright's download host: 12-23,
# cdn.playwright.dev 403); none there, playwright installs its own.
shell() { ls -d "${PLAYWRIGHT_BROWSERS_PATH:-$HOME/.cache/ms-playwright}"/chromium_headless_shell-*/*/chrome-headless-shell 2> /dev/null | tail -1 || true; }
chrome=$(shell)
[ -n "$chrome" ] || { (cd "$CW_HOME/pw" && npx playwright-core install --with-deps chromium-headless-shell); chrome=$(shell); }
[ -n "$chrome" ] || { echo "no chrome-headless-shell installed" >&2; exit 1; }

cat > "$CW_HOME/env.sh" <<ENV
. "\$HOME/.cargo/env"
export PATH="$CW_HOME/bin:\$PATH"
export CW_HOME="$CW_HOME"
export PLAYWRIGHT="$CW_HOME/pw/node_modules/playwright-core/index.mjs"
export CHROME="$chrome"
export FREENET="$HOME/.cargo/bin/freenet"
export PRIVATE_NODES="$CW_HOME/nodes"
ENV
echo "ready: source $CW_HOME/env.sh"; . "$CW_HOME/env.sh"
rustc --version; wasm-bindgen --version; wasm-opt --version; wasm-tools --version; node --version; "$FREENET" --version | awk 'NR == 1'; "$CHROME" --version; echo "$(getconf _NPROCESSORS_ONLN) CPUs, $(awk '/MemTotal/ { printf "%.1f GiB", $2 / 1048576 }' /proc/meminfo) RAM"; echo "chrome $CHROME"
