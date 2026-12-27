#!/bin/sh
# Puts one commit of this repository live. GitHub starts it on the server after the tests on main pass (.github/workflows/ci.yml).
# By hand, on the server:  sh deploy/update.sh COMMIT
# .env and uploaded files are never touched. A new version may change the database's tables when it starts.
# If it does not start, the previous one is put back, with the backup from just before when the tables had changed.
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
changes() { docker compose exec -T db psql -U byapari -Atc 'SELECT count(*) FROM schema_migrations' byapari < /dev/null 2> /dev/null || echo 0; }
docker compose exec -T db pg_dump -U byapari -Fc byapari < /dev/null > backups/update.tmp
backup=backups/before-$(date +%Y%m%d-%H%M%S).dump
mv backups/update.tmp "$backup"
changed=$(changes)
ls -1t backups/before-*.dump | tail -n +11 | xargs -r rm --
umask 022

image=$(docker compose config --images | grep -- -app)
docker tag "$image" "$image:previous"

# The previous version cannot read tables that the new one changed. What was saved in between is kept in failed-*.dump.
restore() {
  [ "$(changes)" != "$changed" ] || return 0
  echo "Restoring the database from the backup"
  docker compose stop app > /dev/null 2>&1
  (umask 077; docker compose exec -T db pg_dump -U byapari -Fc byapari < /dev/null > "backups/failed-$(date +%Y%m%d-%H%M%S).dump") || return 1
  docker compose exec -T db sh -c 'dropdb -U byapari --force byapari && createdb -U byapari byapari' < /dev/null > /dev/null 2>&1 || return 1
  docker compose exec -T db pg_restore -U byapari -d byapari --exit-on-error < "$backup" > /dev/null 2>&1
}

back() {
  echo "The new version did not start. Putting the previous one back."
  docker compose ps -a --format "{{.Service}}: {{.State}} {{.Health}}" || true
  [ -z "$old" ] || git checkout -qf --detach "$old"
  docker tag "$image:previous" "$image"
  restore || echo "The database could not be restored: check the server."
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
