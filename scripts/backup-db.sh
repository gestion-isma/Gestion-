 #!/usr/bin/env bash
set -euo pipefail
: "${DATABASE_URL:?DATABASE_URL doit être définie}"
command -v pg_dump >/dev/null 2>&1 || { echo "pg_dump doit être installé." >&2; exit 1; }
mkdir -p backups
stamp="$(date -u +%Y%m%dT%H%M%SZ)"
file="backups/ismaglobal-${stamp}.dump"
pg_dump --format=custom --no-owner --no-acl "$DATABASE_URL" --file "$file"
echo "Sauvegarde créée : $file (à conserver hors GitHub)."
