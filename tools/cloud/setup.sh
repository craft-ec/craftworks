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
if ! "$CW_HOME/bin/wasm-opt" --version 2> /dev/null | grep -q 'version 125'; then
  curl -sSfL "https://github.com/WebAssembly/binaryen/releases/download/version_125/binaryen-version_125-$arch-linux.tar.gz" | tar -xz -C "$CW_HOME"
  ln -sf "$CW_HOME/binaryen-version_125/bin/wasm-opt" "$CW_HOME/bin/wasm-opt"
fi

if ! node --version 2> /dev/null | grep -q '^v26'; then
  n=$( [ "$arch" = aarch64 ] && echo arm64 || echo x64 )
  v=$(curl -sSf https://nodejs.org/dist/index.json | grep -oE '"v26\.[0-9]+\.[0-9]+"' | head -1 | tr -d '"')
  curl -sSfL "https://nodejs.org/dist/$v/node-$v-linux-$n.tar.xz" | tar -xJ -C "$CW_HOME"
  ln -sf "$CW_HOME/node-$v-linux-$n/bin/"* "$CW_HOME/bin/"
fi
export PATH="$CW_HOME/bin:$PATH"
[ -d "$CW_HOME/pw/node_modules/playwright-core" ] || npm install --silent --prefix "$CW_HOME/pw" playwright-core@1.62.1
(cd "$CW_HOME/pw" && npx playwright-core install --with-deps chromium-headless-shell)
chrome=$(ls -d "$HOME"/.cache/ms-playwright/chromium_headless_shell-*/*/chrome-headless-shell | tail -1)

cat > "$CW_HOME/env.sh" <<ENV
. "\$HOME/.cargo/env"
export PATH="$CW_HOME/bin:\$PATH"
export CW_HOME="$CW_HOME"
export PLAYWRIGHT="$CW_HOME/pw/node_modules/playwright-core/index.mjs"
export CHROME="$chrome"
export FREENET="\$HOME/.cargo/bin/freenet"
ENV
echo "ready: source $CW_HOME/env.sh"; . "$CW_HOME/env.sh"
rustc --version; wasm-bindgen --version; wasm-opt --version; node --version; "$FREENET" --version | head -1; echo "chrome $CHROME"
