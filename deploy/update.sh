#!/bin/sh
# Puts one commit of this repository live. GitHub starts it on the server after the tests on main pass (.github/workflows/ci.yml).
# By hand, on the server:  sh deploy/update.sh COMMIT
# .env, the database and uploaded files are never touched. If the new version does not start, the previous one is put back.
# The output is public on GitHub: never print settings or the app's log here.
set -eu
new=$1
cd "${SITE_DIR:-/srv/byapari}"
exec 9> .git/update.lock
flock -w 900 9
old=$(git rev-parse -q --verify HEAD || true)

start() {
  docker compose up -d --wait --wait-timeout 180 > /dev/null 2>&1 || return 1
  # Caddy keeps running through most updates, so tell it to read its settings again.
  for _ in 1 2 3 4 5; do
    docker compose exec -T web caddy reload --config /etc/caddy/Caddyfile < /dev/null > /dev/null 2>&1 && return 0
    sleep 2
  done
  return 1
}

echo "Saving a backup"
umask 077
mkdir -p backups
docker compose exec -T db pg_dump -U byapari -Fc byapari < /dev/null > backups/update.tmp
mv backups/update.tmp "backups/before-$(date +%Y%m%d-%H%M%S).dump"
ls -1t backups/before-*.dump | tail -n +11 | xargs -r rm --
umask 022

image=$(docker compose config --images | grep -- -app)
docker tag "$image" "$image:previous"

back() {
  echo "The new version did not start. Putting the previous one back."
  docker compose ps -a --format "{{.Service}}: {{.State}} {{.Health}}" || true
  [ -z "$old" ] || git checkout -qf --detach "$old"
  docker tag "$image:previous" "$image"
  if start; then echo "The previous version is running."; else echo "The previous version did not start either: check the server."; fi
  exit 1
}

echo "Building $new"
git checkout -qf --detach "$new"
docker compose build --quiet app > /dev/null 2>&1 || back
echo "Starting"
start || back
docker image prune -f > /dev/null
docker builder prune -f --max-used-space 3GB > /dev/null 2>&1 || true
echo "Live: $new"
