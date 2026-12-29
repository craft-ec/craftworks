#!/usr/bin/env bash
# Build the Craftworks app's compiled packages into packages/build/:
# - the core (wasm + its JS glue); everything else in packages/ is published as it is written;
# - the identity delegate, stripped and GATED (a delegate importing a host function the node lacks never instantiates).
set -euo pipefail
# EVERY PACKAGE PARSES (11-01: a build passed with a syntax error in packages/storage.js — no check parsed the JS).
for f in "$(cd "$(dirname "$0")" && pwd)"/packages/*.js; do node --check "$f" || { echo "build: $f does not parse"; exit 1; }; done
# ONE LOOK PER COMPONENT: a shared class styled only by the package that makes it (tools/style-check.mjs).
node "$(cd "$(dirname "$0")" && pwd)/tools/style-check.mjs"
# A FAILURE IS HANDLED IN ONE PLACE: no package writes its own fallback catch (tools/failure-check.mjs).
node "$(cd "$(dirname "$0")" && pwd)/tools/failure-check.mjs"
# KEYS FOLLOW THE LIST ONE WAY: the listed device enters by itself, the follower takes out (tools/group-check.mjs).
node "$(cd "$(dirname "$0")" && pwd)/tools/group-check.mjs"
# WHO MAY DO WHAT HAS ONE OWNER: the replay, through `roles` — no access rule copied beside it (tools/access-check.mjs).
node "$(cd "$(dirname "$0")" && pwd)/tools/access-check.mjs"
# EVERY CONTRACT THAT CAN CHANGE IS READ ONCE, THEN FOLLOWED: one door, no GET or retry loop elsewhere (tools/read-check.mjs).
node "$(cd "$(dirname "$0")" && pwd)/tools/read-check.mjs"
# A TIMER IS A JOB OR A VIEW'S CLOCK: background work in lifecycle jobs, a view's clock through ctx.every (tools/job-check.mjs).
node "$(cd "$(dirname "$0")" && pwd)/tools/job-check.mjs"
# AN APP RUNS IN ITS OWN FRAME: a page module is the OS's or framed; the not-yet list only shrinks (tools/app-check.mjs).
node "$(cd "$(dirname "$0")" && pwd)/tools/app-check.mjs"
# EVERY SCREEN HAS ONE BEHAVIOUR: drawn through ctx.view; the not-yet list only shrinks (tools/view-check.mjs).
node "$(cd "$(dirname "$0")" && pwd)/tools/view-check.mjs"
# A PACKAGE IN SEVERAL FILES: what one part takes from the shared object, another puts there (tools/parts-check.mjs).
node "$(cd "$(dirname "$0")" && pwd)/tools/parts-check.mjs"
# ONE SUBJECT A FILE, ONE JOB A FUNCTION: no new file over 1,000 lines, no new function over 100 (tools/size-check.mjs).
node "$(cd "$(dirname "$0")" && pwd)/tools/size-check.mjs"
# WHOSE DEVICE WROTE THIS HAS ONE ANSWER: storage.writersOf over craftworks_account::writers (tools/writer-check.mjs).
node "$(cd "$(dirname "$0")" && pwd)/tools/writer-check.mjs"
# THE PAGE's COST GATE (the page's analogue of the delegate's, below): an open page idle for minutes against a slow node
# asks nothing twice in flight, reads no contract nothing lists, repeats no check or journal row, and asks its identity
# nothing more as time passes — each with a negative control that must fire (tools/page-cost-gate.test.mjs).
node --test "$(cd "$(dirname "$0")" && pwd)/tools/page-cost-gate.test.mjs" > /dev/null 2>&1 || { echo "the page fails its cost gate: node --test tools/page-cost-gate.test.mjs" >&2; exit 1; }
# WHERE GIFTS GO: onlyabrak's own addresses, to the character, in the app and the README (tools/donation-check.mjs).
node "$(cd "$(dirname "$0")" && pwd)/tools/donation-check.mjs"
# NO BROWSER STORE in the page (measured 11-25: the app frame is sandboxed without allow-same-origin; localStorage,
# sessionStorage, IndexedDB, cookies and the Cache API all throw — a write there is silently lost, as v458's login record was).
if grep -nE '(localStorage|sessionStorage|indexedDB|document\.cookie|caches)\.' "$(cd "$(dirname "$0")" && pwd)"/packages/*.js >&2; then echo "the page uses a browser store it cannot have (above)" >&2; exit 1; fi
root="$(cd "$(dirname "$0")" && pwd)"
cd "$root"
target="${CARGO_TARGET_DIR:-$root/target}"
cargo build -q --release -p craftworks-core --target wasm32-unknown-unknown
wasm-bindgen --target web --out-name craftworks_core --out-dir packages/build "$target/wasm32-unknown-unknown/release/craftworks_core.wasm"
# BEEKEM (members and keys, docs/proposals/members-and-keys-beekem.md): its own package too, never in the core.
cargo build -q --release -p craftworks-groups --features page --target wasm32-unknown-unknown
wasm-bindgen --target web --out-name craftworks_groups --out-dir packages/build "$target/wasm32-unknown-unknown/release/craftworks_groups.wasm"

# A CO-EDITED DOCUMENT (Automerge, vendored): its own package — never in the core; only what co-edits loads it.
cargo build -q --release -p craftworks-doc --features page --target wasm32-unknown-unknown
wasm-bindgen --target web --out-name craftworks_doc --out-dir packages/build "$target/wasm32-unknown-unknown/release/craftworks_doc.wasm"

# FEEDS: its own package (the storage capability's): a row as a version, and the merge of writers' feeds.
cargo build -q --release -p craftworks-feed --target wasm32-unknown-unknown
wasm-bindgen --target web --out-name craftworks_feed --out-dir packages/build "$target/wasm32-unknown-unknown/release/craftworks_feed.wasm"

# RIVER (river/: its own workspace and lockfile — what it needs moves nothing in the login build; LGPL-3.0, a file alone).
(cd river && CARGO_TARGET_DIR="$target/river" cargo build -q --release --locked --target wasm32-unknown-unknown)
wasm-bindgen --target web --out-name craftworks_river --out-dir packages/build "$target/river/wasm32-unknown-unknown/release/craftworks_river.wasm"

# A SITE's MEDIA BY LINK (media-read/: its own workspace; read by pages people publish with Builder, never by this app).
(cd media-read && CARGO_TARGET_DIR="$target/media-read" cargo build -q --release --locked --target wasm32-unknown-unknown)
wasm-opt -Os --enable-bulk-memory-opt --enable-bulk-memory "$target/media-read/wasm32-unknown-unknown/release/media_read.wasm" -o packages/build/site-reader.wasm

for name in craftworks_core craftworks_groups craftworks_feed craftworks_doc craftworks_river; do
  # Optimised for size (binaryen, the same flags freenet-contracts uses): every page load fetches these.
  wasm-opt -Os --enable-bulk-memory-opt --enable-bulk-memory "packages/build/${name}_bg.wasm" -o "packages/build/${name}_bg.opt.wasm"
  [ -s "packages/build/${name}_bg.opt.wasm" ] || { echo "wasm-opt wrote nothing for $name" >&2; exit 1; }
  mv "packages/build/${name}_bg.opt.wasm" "packages/build/${name}_bg.wasm"
  # A package is loaded as bytes, not as a file beside others: wasm-bindgen's snippet files (inline JS a crate asked
  # for) are put INTO the glue, so it imports nothing by path.
  python3 tools/inline-snippets.py "packages/build/${name}.js"
  echo "$name: $(wc -c < "packages/build/${name}_bg.wasm" | tr -d ' ') B"
done

# THE COST GATE first (FOUNDATION §3 R7): the whole delegate on a node of 10 and 20 accounts — idle writes nothing, a
# change costs only what it touches, no read of a contract nothing lists. A delegate that fails it is not built.
cargo test -q -p craftworks-delegate --lib cost_gate > /dev/null 2>&1 || { echo "the delegate fails its cost gate: cargo test -p craftworks-delegate --lib cost_gate -- --nocapture" >&2; exit 1; }
# (Its own profile, `delegate`: the release with every crate it links for size — Cargo.toml.)
cargo build -q --profile delegate -p craftworks-delegate --target wasm32-unknown-unknown --features freenet-main-delegate${DELEGATE_FEATURES:+,$DELEGATE_FEATURES}
cargo build -q --release -p probe --bin import-gate
# Every custom section but the MANIFEST (`freenet-manifest`: the delegate's wake-ups) removed.
wasm-tools strip -d '^(name|producers|target_features|\.debug.*|linking|reloc\..*|component-type.*)$' "$target/wasm32-unknown-unknown/delegate/craftworks_delegate.wasm" -o packages/build/identity.wasm
# SIZE-OPTIMISED (10-19: 3,540,671 B, past a package's 36 data pieces of 96 KiB — the release would not publish; 12-06,
# G2c 3c/3d.7: the sets' versioned copies put it at 3,565,391 B under -Os — -Oz, 3,528,709 B). Only the features
# Rust's wasm target already emits: nothing the node's runtime does not run.
wasm-opt -Oz --enable-bulk-memory --enable-bulk-memory-opt --enable-sign-ext --enable-mutable-globals --enable-nontrapping-float-to-int --enable-multivalue --enable-reference-types packages/build/identity.wasm -o packages/build/identity.opt.wasm
[ -s packages/build/identity.opt.wasm ] || { echo "wasm-opt wrote nothing for the identity delegate" >&2; exit 1; }
mv packages/build/identity.opt.wasm packages/build/identity.wasm
wasm-tools objdump packages/build/identity.wasm | grep -q 'custom "freenet-manifest"' || { echo "the identity delegate lost its freenet-manifest (its wake-ups)" >&2; exit 1; }
"$target/release/import-gate" packages/build/identity.wasm
# AND nothing imported but the node's own modules (`freenet_*`): the gate above names only what the node defines and
# let a wasm-bindgen placeholder import through (a crate's JS bindings linked in) — a delegate that never instantiates.
python3 tools/wasm-imports.py packages/build/identity.wasm | awk '$1 !~ /^freenet_/ { bad = 1; print "identity.wasm imports " $1 "::" $2 > "/dev/stderr" } END { exit bad }' || { echo "the identity delegate imports what no node provides" >&2; exit 1; }
# THE COPIES DELEGATE (a person's own records held to be put back): its own small build, gated as the identity's.
cargo build -q --profile delegate -p craftworks-copies --target wasm32-unknown-unknown --features freenet-main-delegate
wasm-tools strip -d '^(name|producers|target_features|\.debug.*|linking|reloc\..*|component-type.*)$' "$target/wasm32-unknown-unknown/delegate/craftworks_copies.wasm" -o packages/build/copies.wasm
wasm-opt -Oz --enable-bulk-memory --enable-bulk-memory-opt --enable-sign-ext --enable-mutable-globals --enable-nontrapping-float-to-int --enable-multivalue --enable-reference-types packages/build/copies.wasm -o packages/build/copies.opt.wasm
[ -s packages/build/copies.opt.wasm ] || { echo "wasm-opt wrote nothing for the copies delegate" >&2; exit 1; }
mv packages/build/copies.opt.wasm packages/build/copies.wasm
wasm-tools objdump packages/build/copies.wasm | grep -q 'custom "freenet-manifest"' || { echo "the copies delegate lost its freenet-manifest (its wake-ups)" >&2; exit 1; }
"$target/release/import-gate" packages/build/copies.wasm
python3 tools/wasm-imports.py packages/build/copies.wasm | awk '$1 !~ /^freenet_/ { bad = 1; print "copies.wasm imports " $1 "::" $2 > "/dev/stderr" } END { exit bad }' || { echo "the copies delegate imports what no node has" >&2; exit 1; }
echo "copies: $(wc -c < packages/build/copies.wasm | tr -d ' ') B"
echo "identity: $(wc -c < packages/build/identity.wasm | tr -d ' ') B, sha256 $(shasum -a 256 packages/build/identity.wasm | cut -c1-16)…"
# WHOSE WORK IS IN IT: every crate built above is in THIRD-PARTY-LICENSES.txt, which the app carries (tools/licences.mjs).
node tools/licences.mjs --check
