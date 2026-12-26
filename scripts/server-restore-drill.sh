#!/usr/bin/env bash
# Restore to a separate temporary database; never overwrite the live database.
set -euo pipefail
umask 077
base=/opt/kugni
test -f "$base/KUGNI-MANAGED"
cd "$base/current"
compose=(docker compose --env-file "$base/shared/production.env")
archive=${1:?Supply an absolute backup archive path}
case "$archive" in "$base/backups/kugni-"*.tgz) ;; *) exit 1;; esac
sha256sum -c "$archive.sha256"
work=$(mktemp -d "$base/backups/.restore.XXXXXXXX")
drill="kugni_restore_$(date -u +%Y%m%d%H%M%S)"
cleanup() {
  "${compose[@]}" exec -T db dropdb -U kugni --if-exists "$drill"
  rm -rf -- "$work"
}
trap cleanup EXIT
tar -xzf "$archive" -C "$work"
test -s "$work/production.env"
tar -tzf "$work/storage.tgz" >/dev/null
"${compose[@]}" exec -T db createdb -U kugni "$drill"
"${compose[@]}" exec -T db pg_restore -U kugni -d "$drill" --exit-on-error --no-owner < "$work/database.dump"
for table in users roles records credentials reports executions points_ledger; do
  restored_count=$("${compose[@]}" exec -T db psql -U kugni -d "$drill" -Atc "SELECT count(*) FROM $table")
  # The live worker can keep writing while this drill runs. The checked archive
  # and pg_restore --exit-on-error validate the saved snapshot independently.
  case "$table" in users|roles|records) test "$restored_count" -gt 0 ;; esac
  echo "Restored $table: $restored_count rows"
done
echo 'Database restore drill and storage archive validation passed.'
