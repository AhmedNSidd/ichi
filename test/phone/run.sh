#!/bin/bash
# Plays Ichi on simulated phones. bash test/phone/run.sh [test ...]   (no names: all of them, about 3 minutes)
# Needs: cd test/phone; npm install; npx playwright install chromium
# Every test prints what it saw; the list at the end of its output holds errors and must be empty.
# Pictures land in $OUT (default /tmp/ichi-pictures).
I=$(cd "$(dirname "$0")/../.." && pwd); OUT=${OUT:-/tmp/ichi-pictures}; mkdir -p "$OUT/x"; cd "$OUT/x" || exit 1
[ -d "$I/.tools/browser" ] && export PLAYWRIGHT_BROWSERS_PATH=$I/.tools/browser LD_LIBRARY_PATH=$I/.tools/deb/usr/lib/x86_64-linux-gnu
one() { local n=$1; shift; timeout 85 node "$I/test/phone/$n.mjs" "$@" > "$OUT/$n$1.txt" 2>&1; echo "== $n $* (exit $?)"; tail -n 40 "$OUT/$n$1.txt" | cut -c1-600; }
if [ $# -gt 0 ]; then for t in "$@"; do one "$t" & done; wait; exit; fi
(cd "$I" && node build.js && npm test 2>&1 | grep -E '^(✖|not ok|(ℹ|#) (pass|fail))'; node test/fuzz.mjs 2500 $RANDOM)
one solo & one two & one party & one line & one open & wait
one monkey 3 & one monkey 6 & one watch & one stuck & one down & one stale & wait
one face & one update & one path & one renew & one kb3 & one gest3 & one side & wait
one looks s,m,l & one looks w,t & one chappal & one nudge & one float & wait
one weak 7 & one weak 11 & one weak 23 & wait
