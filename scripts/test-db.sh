#!/usr/bin/env bash
# Only the default local stack; never use a linked/hosted URL.
set -euo pipefail
cd "$(dirname "$0")/.."
command -v psql >/dev/null || { echo "Install psql first." >&2; exit 1; }
db_url='postgresql://postgres:postgres@127.0.0.1:54322/postgres?connect_timeout=5'
shopt -s nullglob
files=(apps/api/supabase/tests/*_smoke.sql)
(("${#files[@]}" > 0)) || { echo "No SQL smoke tests found." >&2; exit 1; }
for file in "${files[@]}"; do
  grep -Eiq '^begin;[[:space:]]*$' "$file" && grep -Eiq '^rollback;[[:space:]]*$' "$file" || { echo "Expected rollback-only smoke test: $file" >&2; exit 1; }
  echo "Running local SQL test: $file"
  psql -X --set=ON_ERROR_STOP=1 --dbname="$db_url" --file="$file"
done
