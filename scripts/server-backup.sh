#!/usr/bin/env bash
# Root-only backups include the encryption key required to restore credentials.
set -euo pipefail
umask 077
base=/opt/kugni
test -f "$base/KUGNI-MANAGED"
exec 9>"$base/backups/.lock"
flock -n 9 || exit 0
release=$(readlink -f "$base/current")
case "$release" in "$base/releases/"*) ;; *) exit 1;; esac
cd "$release"
compose=(docker compose --env-file "$base/shared/production.env")
stamp=$(date -u +%Y%m%dT%H%M%SZ)
work=$(mktemp -d "$base/backups/.backup.XXXXXXXX")
trap 'rm -rf -- "$work"' EXIT
"${compose[@]}" exec -T db pg_dump -U kugni -d kugni -Fc > "$work/database.dump"
test -s "$work/database.dump"
cp "$base/shared/production.env" "$work/production.env"
cp compose.yaml "$work/compose.yaml"
printf '%s\n' "$release" > "$work/release.txt"
tar -czf "$work/storage.tgz" -C "$base/shared/storage" uploads geoip
archive="$base/backups/kugni-$stamp.tgz"
tar -czf "$archive.partial" -C "$work" .
mv "$archive.partial" "$archive"
sha256sum "$archive" > "$archive.sha256"
# Retention applies only to this script's own dated archives, never directories.
find "$base/backups" -maxdepth 1 -type f -name 'kugni-????????T??????Z.tgz*' -mtime +7 -delete
echo "Backup completed: $(basename "$archive")"
