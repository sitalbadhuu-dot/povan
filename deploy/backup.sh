#!/bin/sh
# Saves the database and the uploaded files into backups/. Run from anywhere: sh deploy/backup.sh
# Backups hold personal data: keep them private, and keep a copy on another machine.
#
# Restore (replaces the current data):
#   docker compose stop app
#   docker compose exec -T db sh -c 'dropdb -U byapari --force byapari && createdb -U byapari byapari'
#   docker compose exec -T db pg_restore -U byapari -d byapari --exit-on-error < backups/NAME.dump
#   docker compose start app
#   docker compose exec -T app tar -C /data -xzf - < backups/NAME-uploads.tar.gz
set -eu
cd "$(dirname "$0")/.."
umask 077
export MSYS_NO_PATHCONV=1  # Git Bash on Windows would rewrite /data
mkdir -p backups
name=backups/byapari-$(date +%Y%m%d-%H%M%S)
docker compose exec -T db pg_dump -U byapari -Fc byapari > "$name.dump"
docker compose exec -T app tar -C /data -czf - uploads > "$name-uploads.tar.gz"
echo "Saved $name.dump and $name-uploads.tar.gz"
