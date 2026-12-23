# Edutube backend server deployment

> Inspection date: 2026-12-23. This document records a read-only inspection; no deployment or server restart was performed.

## Server inventory

| Item | Observed value |
| --- | --- |
| SSH | `linuxuser@64.177.229.9` (key-based login works) |
| OS | Alpine Linux 3.25.1, x86_64 |
| Application directory | `/home/linuxuser/edutube-api` |
| Backend | TypeScript, Express 5, compiled to `dist/server.js` |
| Node.js / npm | Node `v26.15.1`, npm `12.2.3`; `package.json` requires Node `>=22` |
| API process | PM2 `edutube-api`, fork mode, one instance, automatic restart, 256 MB memory limit |
| API listener | `0.0.0.0:3000` |
| Database | MongoDB `8.0.4`, PM2 `edutube-mongodb` |
| MongoDB listener | `127.0.0.1:27017` only |
| MongoDB data | `/home/linuxuser/.mongodb/data` |
| MongoDB launcher | `/home/linuxuser/.mongodb/run-mongod` |
| PM2 home / state | `/home/linuxuser/.pm2`, including `dump.pm2` |
| Boot service | OpenRC `pm2` is enabled in the default runlevel and was running |
| Firewall | UFW service was started; its status requires root and could not be read as `linuxuser` |
| Capacity at inspection | About 19 GB disk free, 958 MB RAM with 2.4 GB swap |

The live health check returned:

```json
{"status":"ok","database":"mongodb"}
```

The extension currently uses `http://64.177.229.9:3000` in `/home/tovia/Projects/edutube/src/services/backend-config.ts`, and `/home/tovia/Projects/edutube/manifest.json` grants access to that HTTP origin. No reverse proxy was present in the inspected listener setup; the API is directly exposed on port 3000.

## Backend layout and data

- Source is in `/home/tovia/Projects/edutube/server/src`; TypeScript compiles it to `/home/tovia/Projects/edutube/server/dist` locally and `/home/linuxuser/edutube-api/dist` on the server.
- `/home/tovia/Projects/edutube/server/ecosystem.config.js` starts `dist/server.js` with `NODE_ENV=production`, `HOST=0.0.0.0`, and `PORT=3000`.
- MongoDB stores user API keys, persistent installation tokens, daily quiz quotas, credits, payment sessions, and processed payment signatures.
- The server reads `/home/linuxuser/edutube-api/.env` through `dotenv`. That file and `/home/linuxuser/edutube-api/.client-api-key` are mode `600`; do not copy them into source control or deployment archives.
- The server has no `git` or `rsync` executable. It does have `tar`, `curl`, and the project-local PM2 installation. `sudo` is not available to `linuxuser`; use the server console or an authorized root session for root-only firewall/OpenRC changes.
- Server-only MongoDB files and directories, including `/home/linuxuser/.mongodb`, `/home/linuxuser/.glibc`, and `/home/linuxuser/edutube-api/ecosystem.mongo.config.js`, must be preserved during an API deployment.

## Configuration

The live `.env` contained these keys (values were intentionally not recorded):

```text
API_KEY
OPENROUTER_MODEL
CLIENT_API_KEY
HOST
PORT
MONGODB_URI
MONGODB_DB
```

`API_KEY` and `MONGODB_URI` are required by the current server entry point. The other important settings and defaults are:

| Variable | Purpose / default |
| --- | --- |
| `OPENROUTER_MODEL` | OpenRouter model; defaults to `liquid/lfm-3-1.7b:free` |
| `MONGODB_DB` | Database name; defaults to `edutube` |
| `HOST` / `PORT` | API bind address and port; defaults to `0.0.0.0` and `3000` |
| `SOL_PAYMENT_ADDRESS` | Payment recipient; code default is the configured public recipient in `payment-service.ts` |
| `SOLANA_RPC_URL` | Solana RPC endpoint; defaults to `https://api.mainnet-beta.solana.com` |
| `SOL_PAYMENT_POLL_INTERVAL_MS` | Payment polling interval; defaults to `15000` |
| `SOL_PAYMENT_SESSION_MINUTES` | Payment session lifetime; defaults to `15` |

The live `.env` did not list the four SOL settings, so the code defaults are in use unless changed later. `CLIENT_API_KEY` is present on the server but is not in the local `.env.example` or referenced by the inspected local backend source; confirm its purpose before removing it. Keep `.env` mode `600` and use a secret manager or an equivalently protected deployment secret store for future changes.

## Deployment procedure

Use this procedure only after reviewing the intended release. At inspection, the local checkout was four commits ahead of `origin/main`, and SHA-256 checks differed between local and server copies of `/home/tovia/Projects/edutube/server/src/server.ts` and `/home/tovia/Projects/edutube/server/src/openrouter.ts`. The server has no Git metadata, so do not assume that the running copy matches the local checkout.

### 1. Review the release locally

```sh
git -C /home/tovia/Projects/edutube status --short --branch
git -C /home/tovia/Projects/edutube diff -- server
git -C /home/tovia/Projects/edutube log --oneline -5
```

Confirm the intended commit, run the backend tests, and make sure the release does not contain `.env`, API keys, wallet secrets, or database dumps. Keep the previous local commit available for rollback.

### 2. Transfer source without replacing runtime state

The following archive includes the backend source, lockfiles, build configuration, and example environment file. It excludes `node_modules`, `dist`, and `.env`, and it does not touch the server's MongoDB launcher or data. Run it from any local shell with SSH access:

```sh
tar -C /home/tovia/Projects/edutube/server \
  --exclude='node_modules' --exclude='dist' --exclude='.env' \
  -cf - package.json package-lock.json tsconfig.json ecosystem.config.js \
  README.md free-models.json .env.example src \
  | ssh -o BatchMode=yes linuxuser@64.177.229.9 \
      'tar -C /home/linuxuser/edutube-api -xf -'
```

This is an additive update: it does not delete source files that were removed from the release. Compare the file lists and deliberately remove stale files if the release requires that. Do not include `/home/linuxuser/edutube-api/.env`, `/home/linuxuser/edutube-api/.client-api-key`, `/home/linuxuser/.mongodb`, or `/home/linuxuser/.pm2` in a transfer.

### 3. Install and build on the server

```sh
ssh -o BatchMode=yes linuxuser@64.177.229.9 \
  'cd /home/linuxuser/edutube-api && npm ci && npm run build'
```

`npm ci` uses the committed lockfile and installs the build dependencies. If it fails, stop; do not restart the existing process with a partial build.

### 4. Restart only the API and save PM2 state

```sh
ssh -o BatchMode=yes linuxuser@64.177.229.9 \
  '/home/linuxuser/edutube-api/node_modules/.bin/pm2 restart edutube-api && /home/linuxuser/edutube-api/node_modules/.bin/pm2 save'
```

An API-only release does not require restarting `edutube-mongodb`. If the PM2 ecosystem environment itself is changed, use `pm2 restart edutube-api --update-env` instead; `.env` changes are loaded by the application on restart.

### 5. Verify

```sh
ssh -o BatchMode=yes linuxuser@64.177.229.9 \
  'curl -fsS http://127.0.0.1:3000/health && /home/linuxuser/edutube-api/node_modules/.bin/pm2 list && /home/linuxuser/edutube-api/node_modules/.bin/pm2 logs edutube-api --lines 30 --nostream'

curl -fsS http://64.177.229.9:3000/health
```

The second command verifies the public listener when the firewall and network path permit it. Also smoke-test the extension registration/quiz flow after deployment. Check PM2 for both applications being `online`, and inspect logs for MongoDB connection, OpenRouter, and Solana RPC errors.

## Boot, backup, and rollback

- PM2's OpenRC service runs `pm2 resurrect` as `linuxuser` at boot. Run `pm2 save` after intentional process-list changes; do not generate a second startup script unless the PM2 installation is being rebuilt.
- Back up `/home/linuxuser/edutube-api/.env` through a protected secret channel. Back up MongoDB with a database-aware backup or provider snapshot; do not copy a live WiredTiger data directory as a substitute for a consistent backup.
- For rollback, check out the previous known-good local commit and repeat the archive, build, API restart, and health checks. Preserve the previous `dist` output if a quick rollback is needed. Do not automatically roll back MongoDB data or payment records.
- If rebuilding the whole server, reinstall Node `>=22`, npm, a compatible MongoDB runtime, and PM2; retain the existing database path, launcher, glibc compatibility files, and PM2 home. Root is required for OpenRC and firewall administration.

## Operational notes

- The current API is plain HTTP on port 3000. For a production domain/HTTPS deployment, add a reverse proxy, update the extension backend URL and manifest host permission, and verify forwarded-protocol handling for the secure persistent cookie.
- Recent PM2 logs contained OpenRouter rate-limit/timeout errors and Solana RPC timeout messages even though `/health` was healthy. Monitor these external dependencies; a healthy process alone does not prove chat, quiz, or payment availability.
- UFW was active but its rules could not be inspected without root. Confirm that SSH remains accessible and that only the intended API port is public; MongoDB should remain loopback-only.
