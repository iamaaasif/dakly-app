# Staging backup restore rehearsal

Use the backup and restore scripts described in the [operations guide](../operations.md). Verify the quarterly restore with a staging backup and a separate disposable PostgreSQL database. Use the staging credentials and the backup's matching age identity file.

1. Note the source database's PostgreSQL version, the backup key and its UTC timestamp. Before the backup, record the staging fixture shop's expected counts and migration head. Verify that the staging backup destination is separate from the live R2 files.
2. Create a disposable database and provision the destination cluster roles needed by restored policies, including `dakly_app`. Set `STAGING_RESTORE_DATABASE_URL` to its URL and confirm the target host and database name locally. Keep the database isolated from workers, mail and providers.
3. From the repository root, run `bash ops/restore-postgres.sh "$STAGING_BACKUP_KEY" "$STAGING_RESTORE_DATABASE_URL"` with the backup bucket environment loaded. The script uses a destructive restore against that target. Keep URLs and age identities out of the run record.
4. Connect read-only to the restored database. Check the migration head and compare the expected fixture shop, orders and message counts with the backup record. Exercise an app read with staging fixture permissions and check that a second fixture shop cannot read its records.
5. Record the backup key, restore time, timestamp of the newest restored fixture event, the person who ran it, and the migration and access-check results. Record the gap between the latest usable restore point and the time of the incident or rehearsal. Remove the disposable database when the record is complete.

The [recovery policy](../architecture.md#backups-and-recovery) keeps seven days of managed PostgreSQL recovery points and 30 days of encrypted nightly dumps. A nightly dump alone can be nearly a day old during normal operation. The five-minute data-loss and one-hour recovery targets apply from stage 2. For a managed point-in-time rehearsal, create a separate staging cluster from a selected restore point, run the same fixture checks and record the managed restore point and elapsed time separately from the logical restore.

Under D39, message archives remain for the life of the shop. Store purge deletes the shop's R2 prefix. Contact erasure deletes the archived chat uploads and message archives. Check that staging's R2 lifecycle also expires old versions under the retention policy.

Archive creation can overlap contact erasure on separate workers. The archive worker reconciles late file writes and retries cleanup when object listing or deletion fails. All nine archive integration tests passed on release commit `c0b2241a` with disposable PostgreSQL. They cover late uploads, erased chats and independent archive months. See [archive reconciliation](https://github.com/iamaaasif/dakly-app/pull/1101) and [cleanup retries](https://github.com/iamaaasif/dakly-app/pull/1105).

On 5 December 2026 the local staging rehearsal restored an encrypted PostgreSQL backup in 17 seconds. The source and restored database both had two synthetic shops and 180 migration records. The fixture owner could read the shop's product and saw zero products from the other shop. Keep OPS-3 open until the staging R2 version expiry policy is verified.
