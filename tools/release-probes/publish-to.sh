#!/usr/bin/env bash
# PUBLISH a built tree to ONE private test node: publish-to.sh <tree> [port, default 17691]
# Carries the identity builds the site before knows (PREVIOUS_SITE) and sends only what that site does not hold
# (PUBLISHED_MANIFEST: a PUT of a piece the node held already went unanswered — 10-28, fx: 971 of 1516, every try).
# A FRESH node (never published to: its signer holds no key) is provisioned once: PUBLISH_KEY_SEED=<the seed the nodes'
# site is made from>, and SITE its address when it is not the Mac's. Only then may the site before be missing.
# A publish that fails stops here: a probe run on the build before tests nothing.
# CRAFTWORKS_TOKEN=on: with the token (its clock, Wallet, vouching) — without it, off, as a release goes out.
set -uo pipefail
TREE=${1:?the tree to publish}; PORT=${2:-17691}
SITE=${SITE:-EckhKsQWCG6hSJqhRvxXqBEkFMBCm41YHTKnKRmMznpJ}
here="$(cd "$(dirname "$0")" && pwd)"
. "$here/platform.sh"
OUT=$(mktemp -d)
bash "$here/../previous-site.sh" "http://127.0.0.1:$PORT/v1/contract/web/$SITE" "$OUT/previous" > /dev/null || {
  [ -n "${PUBLISH_KEY_SEED:-}" ] || { echo "PUBLISH: the site before could not be read on $PORT"; exit 1; }
  echo "PUBLISH: no site on $PORT yet: provisioning it (PUBLISH_KEY_SEED)"; mkdir -p "$OUT/previous/p"; echo '{}' > "$OUT/previous/manifest.json"
}
(cd "$TREE" && PUBLISHED_MANIFEST="$OUT/previous/manifest.json" PREVIOUS_SITE="$OUT/previous" CRAFTWORKS_TOKEN="${CRAFTWORKS_TOKEN:-off}" locked 600 /tmp/craftworks-realnet.lock \
  ./target/debug/publish-craftworks "ws://127.0.0.1:$PORT/v1/contract/command?encodingProtocol=native" . > "$OUT/pub.log" 2>&1)
rc=$?
# (PUB_LOG=<file>: the publisher's whole log kept — what it sent, what was up already, what went unanswered.)
[ -n "${PUB_LOG:-}" ] && cp "$OUT/pub.log" "$PUB_LOG"
echo "PUBLISH=$rc $(grep -E '^site craftworks|^SITE ' "$OUT/pub.log" | tr '\n' ' ')"
[ "$rc" = 0 ] || { tail -2 "$OUT/pub.log"; exit 1; }
rm -rf "$OUT"
