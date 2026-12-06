#!/usr/bin/env bash
set -euo pipefail

cd "$HOME/Strokers-room-test"
state_dir="${XDG_STATE_HOME:-$HOME/.local/state}/strokers-optiplex-dev"
mkdir -p "$state_dir"

# The lock also covers manual runs alongside the timer.
exec 9>"$state_dir/deploy.lock"
flock -n 9 || exit 0

remote=https://github.com/Soopahfly/Strokers.git
request_ref=refs/tags/optiplex-dev
request=$(git ls-remote --refs "$remote" "$request_ref")
[[ -n "$request" ]] || exit 0
read -r requested_sha _ <<< "$request"
if [[ -f "$state_dir/deployed" && $(<"$state_dir/deployed") == "$requested_sha" ]] &&
   [[ $(git rev-parse HEAD) == "$requested_sha" ]]; then
  exit 0
fi

git fetch --no-tags "$remote" \
  '+refs/heads/main:refs/strokers-deploy/main' \
  "+$request_ref:refs/strokers-deploy/request"
commit=$(git rev-parse --verify 'refs/strokers-deploy/request^{commit}')
if [[ "$commit" != "$requested_sha" ]]; then
  # A newer dispatch arrived between the two reads. Pick it up next time.
  exit 0
fi
if ! git merge-base --is-ancestor "$commit" refs/strokers-deploy/main; then
  printf 'Deployment request %s is outside main.\n' "$commit" >&2
  exit 1
fi
if [[ -n $(git status --porcelain --untracked-files=no) ]]; then
  printf 'Commit or stash tracked changes in Strokers-room-test first.\n' >&2
  exit 1
fi

git switch --detach "$commit"
export PUBLIC_ORIGIN=https://stroker-dev.checkyourbadself.co.uk
export STROKES_PORT=8086 STROKES_IMAGE_TAG=room-test
docker compose -p strokers-room-test -f compose.yaml up -d --build --wait --wait-timeout 90 strokers
printf '%s\n' "$commit" > "$state_dir/deployed.new"
mv -f "$state_dir/deployed.new" "$state_dir/deployed"
printf 'OptiPlex dev deployed %s\n' "$commit"
