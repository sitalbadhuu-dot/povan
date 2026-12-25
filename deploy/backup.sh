#!/bin/sh
# Saves the database and the uploaded files into backups/. Run from anywhere: sh deploy/backup.sh
# Restore steps: docs/DOCKER_GUIDE.md. Backups hold personal data: keep them private, and keep a copy on another machine.
set -eu
cd "$(dirname "$0")/.."
umask 077
export MSYS_NO_PATHCONV=1  # Git Bash on Windows would rewrite /data
mkdir -p backups
name=backups/byapari-$(date +%Y%m%d-%H%M%S)
docker compose exec -T db pg_dump -U byapari -Fc byapari > "$name.dump"
docker compose exec -T app tar -C /data -czf - uploads > "$name-uploads.tar.gz"
echo "Saved $name.dump and $name-uploads.tar.gz"
