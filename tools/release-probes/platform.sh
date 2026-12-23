# WHAT DIFFERS BETWEEN macOS AND LINUX, once — sourced by the probe and gate scripts, never a second copy of a script.
# locked <seconds> <lock file> <command…>: the command under the lock, waited for at most that long.
if command -v lockf > /dev/null; then locked() { lockf -t "$@"; }
elif command -v flock > /dev/null; then locked() { flock -w "$@"; }
else echo "neither lockf (macOS) nor flock (Linux) is here" >&2; exit 1; fi
# CHROME: what is given, else the newest headless shell playwright installed (its cache dir is the platform's).
case "$(uname -s)" in Darwin) pw_cache=$HOME/Library/Caches/ms-playwright ;; *) pw_cache=$HOME/.cache/ms-playwright ;; esac
export CHROME="${CHROME:-$(ls -d "${PLAYWRIGHT_BROWSERS_PATH:-$pw_cache}"/chromium_headless_shell-*/*/chrome-headless-shell 2> /dev/null | tail -1)}"
