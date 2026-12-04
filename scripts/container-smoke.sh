#!/usr/bin/env bash
set -euo pipefail

image=${1:-strokers:ci}
container="strokers-smoke-$$"
volume="strokers-smoke-data-$$"
public_origin=https://strokers.example.test
cleanup() {
  docker rm -f "$container" >/dev/null 2>&1 || true
  docker volume rm "$volume" >/dev/null 2>&1 || true
}
trap cleanup EXIT
docker volume create "$volume" >/dev/null

start() {
  docker run -d --name "$container" -p 127.0.0.1::3000 \
    -v "$volume:/data" -e "PUBLIC_ORIGIN=$public_origin" "$image" >/dev/null
  url="http://$(docker port "$container" 3000/tcp)"
  for _ in {1..30}; do
    if curl -fsS "$url/" >/dev/null 2>&1; then return; fi
    sleep 1
  done
  docker logs "$container" >&2
  return 1
}

api() {
  curl -fsS -X POST -H "Origin: $public_origin" \
    -H 'Content-Type: application/json' --data "$2" "$url/api/$1"
}

start
page=$(curl -fsS "$url/")
grep -Eq 'class="version">v[0-9]+\.[0-9]+\.[0-9]+ · [0-9a-f]{8}<' <<< "$page"
test "$(docker exec "$container" id -u)" -ne 0
status=$(curl -sS -o /dev/null -w '%{http_code}' -X POST \
  -H 'Origin: https://unrelated.example.test' -H "X-Forwarded-Host: unrelated.example.test" \
  -H 'X-Forwarded-Proto: https' -H 'Content-Type: application/json' --data '{}' "$url/api/create")
test "$status" = 403
host=$(api create '{"mode":"duel","accessCode":"smoke-room-passphrase","nickname":"Host"}')
join=$(node -e 'const host=JSON.parse(process.argv[1]); process.stdout.write(JSON.stringify({code:host.code}))' "$host")
status=$(curl -sS -o /dev/null -w '%{http_code}' -X POST \
  -H "Origin: $public_origin" -H 'Content-Type: application/json' --data "$join" "$url/api/join")
test "$status" = 401
guest=$(api join "$(node -e '
  const invite=JSON.parse(process.argv[1]);
  console.log(JSON.stringify({...invite,accessCode:"smoke-room-passphrase",nickname:"Guest"}));
' "$join")")
api ready "$host" >/dev/null
api ready "$guest" | node -e '
  const result=JSON.parse(require("node:fs").readFileSync(0,"utf8"));
  if(result.match?.seats.length!==2 || result.players[1]?.nickname!=="Guest") process.exit(1);
'
docker rm -f "$container" >/dev/null

start
api sync "$host" | node -e '
  const result=JSON.parse(require("node:fs").readFileSync(0,"utf8"));
  if(result.players.length!==2 || result.match?.seats.length!==2) process.exit(1);
'
echo "Non-root runtime, proxy origin checks, protected joining and SQLite persistence passed."
