#!/usr/bin/env bash
set -euo pipefail

: "${DATABASE_URL:?DATABASE_URL doit être définie}"
command -v pg_dump >/dev/null 2>&1 || { echo "pg_dump doit être installé." >&2; exit 1; }
command -v pg_restore >/dev/null 2>&1 || { echo "pg_restore doit être installé pour vérifier la sauvegarde." >&2; exit 1; }
command -v sha256sum >/dev/null 2>&1 || { echo "sha256sum doit être installé." >&2; exit 1; }

umask 077
mkdir -p backups
stamp="$(date -u +%Y%m%dT%H%M%SZ)"
file="backups/ismaglobal-${stamp}.dump"
tmp="${file}.partial"
trap 'rm -f "$tmp"' EXIT

pg_dump --format=custom --no-owner --no-acl "$DATABASE_URL" --file "$tmp"
test -s "$tmp"
pg_restore --list "$tmp" >/dev/null
mv "$tmp" "$file"
sha256sum "$file" > "${file}.sha256"
chmod 600 "$file" "${file}.sha256"
trap - EXIT

echo "Sauvegarde vérifiée : $file"
echo "Empreinte SHA-256 : ${file}.sha256"
echo "IMPORTANT : copiez immédiatement ces deux fichiers vers un stockage hors site chiffré."
