#!/bin/sh
# Creates .env with new random passwords. Run once on each computer or server, from the project folder:
#   sh deploy/make-env.sh you@example.com "Your Name" http://localhost:8080      your own computer
#   sh deploy/make-env.sh you@example.com "Your Name" http://203.0.113.5         a server, by its IP address
#   sh deploy/make-env.sh you@example.com "Your Name" https://shop.example.com   a server with a domain (automatic HTTPS)
set -eu
cd "$(dirname "$0")/.."
if [ $# -ne 3 ]; then sed -n '3,5s/^# *//p' "$0"; exit 1; fi
if [ -e .env ]; then
  echo ".env already exists. It holds the password of your existing database, so it was not changed." >&2; exit 1
fi
command -v openssl >/dev/null || { echo "openssl is required." >&2; exit 1; }
url=${3%/}
rest=${url#*://}; host=${rest%%:*}; port=${rest##*:}
[ "$port" = "$rest" ] && port=
https_port=443
case "$url" in
  https://*) site=$host; http_port=80 ;;
  http://localhost*) site=:80; http_port=127.0.0.1:${port:-80}; https_port=127.0.0.1:8443 ;;
  http://*) site=:80; http_port=${port:-80} ;;
  *) echo "The address must start with http:// or https://" >&2; exit 1 ;;
esac
db=$(openssl rand -hex 24)
# Letters and numbers only; "Bp7-" guarantees both are present.
admin="Bp7-$(openssl rand -hex 10)"
umask 077
cat > .env <<EOF
# Created by deploy/make-env.sh. Private: never commit or share this file.
PUBLIC_URL=$url
SITE_ADDRESS=$site
HTTP_PORT=$http_port
HTTPS_PORT=$https_port

# Database. Do not change this password after the first start: the database keeps the original one.
POSTGRES_PASSWORD=$db
# Used only by "npm run dev" on your own computer. Docker uses the separate database "byapari".
DATABASE_URL=postgres://byapari:$db@localhost:5432/byapari_dev

# Signs login sessions. Changing it signs everybody out.
JWT_SECRET=$(openssl rand -hex 32)

# Owner account, created on the first start. Change the password on the website after signing in.
SUPERADMIN_EMAIL=$1
SUPERADMIN_NAME="$2"
SUPERADMIN_PASSWORD=$admin

# Email (needed for new users to verify their address). See .env.example for every other setting.
# SMTP_HOST=
# SMTP_PORT=587
# SMTP_USER=
# SMTP_PASS=
# MAIL_FROM="Byapari <no-reply@your-domain.example>"
EOF
echo "Created .env. Your Super Admin password is on the SUPERADMIN_PASSWORD line."
