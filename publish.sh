#!/bin/bash
# Publishes this folder, also while people play: the tables are saved, the new version takes them over, and the phones reconnect by themselves.
# Only when the shape of a saved table changed (SHAPE in src/room.js) old tables cannot be taken over. Then it waits until nobody has played for 90 s.
# bash publish.sh [tries, 5 s each]     Settings in publish.env:
#   COMPOSE=file with a service "ichi" and the image ichi:local    export ICHI_URL=https://.../    export ICHI_IP=address of the web server, if needed
I=$(cd "$(dirname "$0")" && pwd); cd "$I" || exit 1
. ./publish.env || exit 1
shape() { grep -oE 'SHAPE = [0-9]+'; }
if [ "$(docker exec ichi cat src/room.js 2>/dev/null | shape)" != "$(shape < src/room.js)" ]; then
  echo "tables cannot be taken over this time: waiting for a quiet moment"
  q() { docker logs --since 90s caddy 2>&1 | grep -cE '/ichi/api/[a-z0-9]+/(move|chat|emote|deal|join|bot)'; }
  for i in $(seq 1 "${1:-6}"); do [ "$(q)" = 0 ] && break; sleep 5; done
  [ "$(q)" = 0 ] || { echo "somebody is playing, NOT published"; exit 1; }
fi
npm test > /tmp/ichi-test.txt 2>&1 || { echo "tests failed, NOT published: /tmp/ichi-test.txt"; exit 1; }
docker tag ichi:local ichi:before # to go back: tag it ichi:local again and start it without --build
docker compose -f "$COMPOSE" up -d --no-deps --build ichi 2>&1 | tail -1; sleep 4; docker logs ichi 2>&1 | grep -v '^Bot' | tail -2
v() { grep -oE "VERSION = '[0-9a-f]{12}'"; }
host=${ICHI_URL#https://}; host=${host%%/*}
[ "$(curl -s ${ICHI_IP:+--resolve "$host:443:$ICHI_IP"} "$ICHI_URL" | v)" = "$(v < dist/index.html)" ] && echo live
bash "$I/test/phone/run.sh" live
