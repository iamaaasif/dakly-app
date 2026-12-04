# Staging deploy and rollback rehearsal

Use the staging environment in the [Deploy workflow](../../.github/workflows/deploy.yml). The commands below run on the staging Droplet. Run them with fake or sandbox integrations configured for staging.

## Before deploying

- Confirm that the candidate commit passed CI and that the registry contains its API, worker, web and migration images.
- Record the healthy build from `/opt/dakly/state/current-tag`. Confirm that its images are still in the registry.
- Check that the candidate migration is compatible with this build. Rollback swaps images while keeping the migrated database.
- Confirm the repository has `DAKLY_REGISTRY` and the `REGISTRY_TOKEN` secret for publishing images. An automatic run without the registry variable reports that it skipped publication and staging.
- Confirm that the staging environment has `DEPLOY_HOST`, `DEPLOY_HOST_KEY`, `DEPLOY_USER` and the `DEPLOY_SSH_KEY` secret. Check the expected host before starting. A deploy or rollback with missing settings fails before SSH and prints the missing variable names.

## Rehearsal

1. Dispatch Deploy with target `staging`, action `deploy`, and the candidate commit SHA. Confirm that the migration ran once and that the API health probe passed. Check that `state/current-tag` contains the candidate and `state/previous-tag` contains the earlier build.
2. Open the staging web app, sign in as the fixture owner and load the inbox. Queue a harmless job in that shop and verify the worker consumes it. Keep test traffic on fake or sandbox integrations.
3. Dispatch Deploy with target `staging` and action `rollback`. Confirm that the earlier build is current, the candidate is previous, and the API, sign-in and inbox work against the migrated database. Check that the rollback ran no migration.
4. Redeploy the candidate SHA, repeat the health and inbox checks, and record where staging ended. If the candidate is unhealthy, keep the earlier healthy tag and record the deploy failure.

Record the CI and Deploy run links, the two commit SHAs, the migration outcome, the health and worker results, the rollback time, and the final healthy tag. Keep the task open until a run on staging supplies this evidence.

## Local dry run

Run `bash ops/test/run.sh` from the repository root. It uses stand-ins for Docker, HTTP, object storage and PostgreSQL. The deploy scenarios check migration failure before restart, recovery from an unhealthy candidate, and a healthy and unhealthy rollback. The backup scenarios require `age` and `age-keygen`.
