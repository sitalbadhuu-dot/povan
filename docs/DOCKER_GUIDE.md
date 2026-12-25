# Run Byapari with Docker and PostgreSQL

Three containers, started together by `compose.yaml`:

| Container | What it is | Reachable from |
|---|---|---|
| `web` | Caddy web server: compression, and automatic HTTPS when you use a domain | The internet (ports 80 and 443) |
| `app` | Byapari website and API (`Dockerfile`) | Only through `web` |
| `db` | PostgreSQL 17 | Only the same machine (`127.0.0.1:5432`) |

Data is kept in Docker volumes, so it survives restarts, updates and `docker compose down`: `byapari_postgres` (database), `byapari_uploads` (uploaded files) and `byapari_caddy` (certificates). **`docker compose down -v` deletes all of it.**

## On your own computer

Start Docker Desktop. The first time only, create the settings file. In Git Bash:

```bash
sh deploy/make-env.sh you@example.com "Your Name" http://localhost:8080
```

Then:

```powershell
docker compose up -d --build
```

Open http://localhost:8080 and sign in with your email and the password on the `SUPERADMIN_PASSWORD` line of `.env`. This site has the standard categories and no demo data.

### Development with demo data

`npm run dev` uses a second database, `byapari_dev`, in the same PostgreSQL container. It is created and filled with demo data on first use, and the Docker site never sees it.

```powershell
npm run db:up
```

```powershell
npm run dev
```

- `npm run seed` empties `byapari_dev` and loads fresh demo data.
- `npm run import-json` copies an older `data/db.json` into an **empty** database. The JSON file is not changed.
- Look inside the database: `docker compose exec db psql -U byapari byapari_dev`

## On a server (EC2 or any Ubuntu machine)

These steps were written for Ubuntu 24.04. The containers were tested on Windows with Docker Desktop, **not yet on EC2**.

1. **Create the instance.** 2 GB of memory (such as `t3.small`) and a 20 GB disk are a sensible start. In the security group allow **80** and **443** from anywhere, and **22** only from your own IP address. Never open 5432 or 4000. Attach an Elastic IP so the address does not change.
2. **Install Docker**, then sign out and in again:

   ```bash
   curl -fsSL https://get.docker.com | sudo sh && sudo usermod -aG docker $USER
   ```

3. **Add swap**, because building the website needs more memory than running it:

   ```bash
   sudo fallocate -l 2G /swapfile && sudo chmod 600 /swapfile && sudo mkswap /swapfile && sudo swapon /swapfile && echo '/swapfile none swap sw 0 0' | sudo tee -a /etc/fstab
   ```

4. **Get the code** with `git clone`, and `cd` into it.
5. **Create the settings.** Every server gets its own passwords; do not copy `.env` from your computer.

   ```bash
   sh deploy/make-env.sh you@example.com "Your Name" https://shop.example.com
   ```

   Point the domain's A record at the server first; the HTTPS certificate is then fetched automatically. For a first look without a domain use `http://YOUR-IP`, but passwords then travel unencrypted, so do not let real customers use it.
6. **Start it:**

   ```bash
   docker compose up -d --build
   ```

7. Sign in, change your password, then empty the `SUPERADMIN_PASSWORD=` line in `.env`. It is only used while the account does not exist.

### Before real users

- **Email (SMTP) must be set in `.env`.** New users have to verify their address, and without SMTP the message is never sent.
- Read [SECURITY.md](SECURITY.md) and the open items in [DEPLOYMENT_GUIDE.md](DEPLOYMENT_GUIDE.md).

## Everyday commands

| Task | Command |
|---|---|
| Is everything healthy? | `docker compose ps` |
| Read the logs | `docker compose logs -f app` |
| Update to new code | `git pull`, then `docker compose up -d --build` |
| Apply a change in `.env` | `docker compose up -d` |
| Stop, keeping all data | `docker compose down` |

## Changing the address later

Edit `PUBLIC_URL` and `SITE_ADDRESS` in `.env` (for a domain: `https://shop.example.com` and `shop.example.com`), then run `docker compose up -d`. Do not run `make-env.sh` again or change `POSTGRES_PASSWORD`: the database keeps its original password.

## Backups

```bash
sh deploy/backup.sh
```

This writes the database and the uploaded files to `backups/`. Run it daily with cron and copy the files to another machine, for example S3; a backup on the same disk does not help if the server is lost.

Restore into a running site. **This replaces the current data:**

```bash
docker compose stop app
docker compose exec -T db pg_restore -U byapari -d byapari --clean --if-exists --single-transaction < backups/NAME.dump
docker compose start app
docker compose exec -T app tar -C /data -xzf - < backups/NAME-uploads.tar.gz
```

## Limits to know about

- Run **one** `app` container. The deadline and email timers run inside it, and uploaded files are on its disk.
- Each collection is one table holding the record as JSONB, with indexes on the fields used for filtering. Product search and several lists still load the records and filter them in the app: fine for thousands of products, but to be moved into SQL before there are many more.
- Moving to Amazon RDS later: set `DATABASE_URL` in `compose.yaml` to the RDS address, add `DATABASE_SSL=1`, and load a backup there. Not tested yet.
