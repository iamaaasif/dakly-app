# Incident response

What to do when production is down, wrong or leaking. Commands are in [operations.md](operations.md). Targets are in [architecture.md](architecture.md) under Backups and recovery: lose at most 5 minutes of data and be back within 1 hour (stage 2 onward).

## Severity

| Level | Meaning                                                             | First response |
| ----- | ------------------------------------------------------------------- | -------------- |
| 1     | Shops cannot sign in, receive messages or pay; data lost or exposed | Right away     |
| 2     | One feature or provider is down and shops have a workaround         | Same day       |
| 3     | A bug that slows shops down and has a workaround; no data lost      | Next work day  |

## First ten minutes

1. Say who leads. One person decides; others report what they see.
2. Open a note with the time, what shops see and who is on it. Add each action with its time as you go.
3. Check the last deploy in `/opt/dakly/state/deploys.log` and the queue and error dashboards. Most incidents follow a change.
4. Pick the runbook below. If none fits, stop the damage first (pause the job or provider, or roll back) and look for the cause after.

## Runbooks

**Bad deploy.** Run `ops/rollback.sh` on the host, or run the Deploy workflow with action `rollback`. The previous images start; migrations stay, and they only add, so the old version still runs. If a migration itself is the problem, stop and read [operations.md](operations.md) before touching the database.

**Database lost or damaged.** First try the managed point-in-time restore (7 days) into a new database and point `DATABASE_URL` at it. If that is not possible, restore the latest nightly dump with `ops/restore-postgres.sh latest <new database url>`; it is encrypted, so the owner brings the age key. Point the app at the new database only after a spot check of recent orders and chats. Valkey needs no restore: queues are rebuilt from the outbox.

**Messaging provider down.** Switch SMS to the backup provider from the admin panel. For WhatsApp or Meta, pause automations and campaigns so messages are not marked failed, then tell shops what to expect.

**Secret or token exposed.** Rotate it first, then work out where it was used. Meta, courier and payment tokens are rotated in the vendor's console and replaced through the secrets workflow; the master encryption key follows the key rotation steps in [scale-and-security.md](scale-and-security.md).

**Shop data exposed to another shop or person.** Treat as level 1. Turn off the affected endpoint or feature flag, keep the logs, and list which shops and which fields were reached. Legal notice duties are in "To decide" below.

## After the incident

Within three working days, write what happened, how long shops were affected, what was lost, and the changes that would have prevented it. Add each change as a task in [tasks.md](tasks.md). Keep the note in the repository's `docs/reviews/` folder.

## To decide (owner)

These need an owner decision and are not guessed here. Record each answer in [product/decisions.md](product/decisions.md).

- Who is on call, how they are reached, and who backs them up.
- Where incident alerts go (the on-call channel in [architecture.md](architecture.md) is not set up yet).
- Recovery periods per data type, if they differ from the 5 minute and 1 hour targets.
- Whether and when shops and Bangladeshi authorities must be told after a data breach, and who sends it.
