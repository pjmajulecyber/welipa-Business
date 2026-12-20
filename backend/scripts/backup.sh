#!/bin/sh
# Encrypted logical backup of the WELIPA Business database.
# Production should rely on the managed database's point-in-time recovery; this is the
# additional off-site copy. Needs DATABASE_URL, BACKUP_DIR and an age/GPG recipient.
#   BACKUP_RECIPIENT="age1..." scripts/backup.sh
set -eu
: "${DATABASE_URL:?}" "${BACKUP_DIR:?}" "${BACKUP_RECIPIENT:?}"
ts=$(date -u +%Y%m%dT%H%M%SZ)
out="$BACKUP_DIR/welipa-business-$ts.dump.age"
pg_dump --format=custom --no-owner "$DATABASE_URL" | age --recipient "$BACKUP_RECIPIENT" > "$out"
echo "wrote $out"
# Restore (into an empty database):
#   age --decrypt -i key.txt "$out" | pg_restore --no-owner --dbname "$RESTORE_DATABASE_URL"
