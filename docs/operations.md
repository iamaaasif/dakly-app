# Operations: deploy, rollback, backup, restore

Scripts live in `ops/`, images are built from `deploy/Dockerfile`, and the stack for each Droplet is `deploy/compose.yml`. The design is in [architecture.md](architecture.md) under CI and deploys, and Backups and recovery. Tasks: OPS-1 (deploys) and OPS-3 (backups).

## Host layout

The staging Droplet keeps everything in `/opt/dakly`: `compose.yml` (a copy of `deploy/compose.yml`), `.env` with the app settings and managed database URLs, and `state/` with `current-tag`, `previous-tag` and `deploys.log`. `DAKLY_REGISTRY` names the container registry path, for example `registry.digitalocean.com/<registry>`.

## Images

One build makes four images: `dakly-api`, `dakly-worker`, `dakly-web` and `dakly-migrate`. Tag them with the git commit. The web image uses the Compose `api` service for its built proxy routes and server-side session checks.

```bash
docker build --target api -t "$DAKLY_REGISTRY/dakly-api:$SHA" -f deploy/Dockerfile .
```

## Deploy

```bash
DAKLY_REGISTRY=... ops/deploy.sh <tag>
```

The script takes a lock, pulls the images, runs the migration image once, restarts api, worker and web, and polls `GET /health` for up to a minute. When the new version is healthy it records the tag. When it is not, it starts the last good tag again and exits with an error. A failed migration stops before anything restarts.

## Roll back

```bash
DAKLY_REGISTRY=... ops/rollback.sh
```

This starts the tag recorded before the current one. It does not undo migrations. A migration must therefore work with the version before it: add columns and tables in one release, and drop or rename them in a later release once no running version reads them.

## Backup

`ops/backup-postgres.sh` runs nightly from a timer. It dumps the database with `pg_dump`, encrypts the dump with age, uploads it to the backup bucket as `postgres/dakly-<UTC time>.dump.age`, and deletes dumps older than 30 days (`BACKUP_RETENTION_DAYS`). The bucket is in another region from the primary Cloudflare R2 data. Settings: `DATABASE_ADMIN_URL`, `BACKUP_AGE_RECIPIENT`, `BACKUP_BUCKET`, `BACKUP_ENDPOINT` and the bucket's `AWS_ACCESS_KEY_ID` and `AWS_SECRET_ACCESS_KEY`. The age private key is kept offline by the owner, never on the Droplet.

## Restore and drill

Follow the [backup restore rehearsal](operations/backup-restore-rehearsal.md) to prepare the disposable target and record evidence.

```bash
ops/restore-postgres.sh latest postgres://...staging-restore-database
```

The target is always named on the command line. The script refuses a URL equal to `DATABASE_URL` or `DATABASE_ADMIN_URL`. It prints how many seconds the restore took. Every quarter, restore the latest dump into staging and add the date and the time taken to the table below.

| Date | Backup restored | Time taken | Done by |
| ---- | --------------- | ---------- | ------- |

## Deploy workflow

Use the [staging deploy rehearsal](operations/staging-deploy-rehearsal.md) to record deploy and rollback evidence.

`.github/workflows/deploy.yml` builds, scans and pushes the four images after CI passes on a push to `main`, then deploys that commit to staging over SSH. See the [release gates](operations/release-gates.md) for the required checks. Production is a manual run of the same workflow: choose `production`, then `deploy` with a commit SHA that staging already runs, or `rollback`. The approval rule lives on the `production` GitHub environment. The workflow does nothing until the environment has these, set by a person:

| Where                | Name                                            | Value                                                                    |
| -------------------- | ----------------------------------------------- | ------------------------------------------------------------------------ |
| Repository variable  | `DAKLY_REGISTRY`                                | Registry path, for example `registry.digitalocean.com/<registry>`        |
| Repository secret    | `REGISTRY_TOKEN`                                | Registry access token                                                    |
| Environment variable | `DEPLOY_HOST`, `DEPLOY_USER`, `DEPLOY_HOST_KEY` | Droplet address, login user and its SSH host key line (without the host) |
| Environment secret   | `DEPLOY_SSH_KEY`                                | Private key allowed to log in as that user                               |

Each Droplet also needs `/opt/dakly/.env`, Docker logged in to the registry, and `flock` and `curl` installed. See [incident-response.md](incident-response.md) for what to do when a deploy goes wrong.

## Tests

`ops/test/run.sh` runs the scripts against stand-in docker, curl and aws commands, with real age encryption. CI runs it on every pull request.
