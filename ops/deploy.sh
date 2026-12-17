#!/usr/bin/env bash
# Installed separately by the host administrator as an SSH forced command.
set -euo pipefail
umask 077
cd /opt/chores
exec 9>deploy.lock
flock -w 300 9
sha=${SSH_ORIGINAL_COMMAND:-}
[[ "$sha" =~ ^[0-9a-f]{40}$ ]] || exit 2
test -s data/chores.sqlite
if [[ ! -d source.git ]]; then git init --bare source.git; fi
git -C source.git fetch -q --depth=1 https://github.com/ozankaya4/chores.git refs/heads/main
[[ "$(git -C source.git rev-parse FETCH_HEAD)" == "$sha" ]] || { echo "Superseded revision"; exit 3; }

git -C source.git archive "$sha" | docker build -q -t "chores:$sha" -
old=$(docker inspect --format '{{.Config.Image}}' chores-web 2>/dev/null || true)
start() {
  docker run -d --name chores-web --restart unless-stopped --init \
    --read-only --cap-drop ALL --security-opt no-new-privileges \
    --memory 512m --pids-limit 128 --log-opt max-size=5m --log-opt max-file=2 \
    -v /opt/chores/data:/data -p 127.0.0.1:18580:3000 \
    -e ORIGIN=https://chores.ozankaya.net "$1"
}
if [[ -n "$old" ]]; then docker stop -t 10 chores-web && docker rm chores-web; fi
if start "chores:$sha"; then
  for i in {1..20}; do
    if curl -fs http://127.0.0.1:18580/health | grep -q '"ok":true'; then
      echo "Ready: $sha"
      exit 0
    fi
    sleep 1
  done
fi
docker rm -f chores-web || true
if [[ -n "$old" ]]; then start "$old"; fi
exit 1
