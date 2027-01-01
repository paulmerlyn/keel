#!/bin/zsh
# Back up the real Keel database and keep only the three newest backups.
#
# Run this while the dev server is stopped. Keel uses SQLite WAL mode, so
# copying only keel.db while the app is running could miss transactions that
# are still in the write-ahead log.
set -eu

cd "$(dirname "$0")/../.."

source_db="data/keel.db"
if [[ ! -f "$source_db" ]]; then
  echo "No database found at $source_db" >&2
  exit 1
fi

backup_db="data/keel-backup-$(date +%Y%m%d-%H%M).db"
if [[ -e "$backup_db" ]]; then
  echo "Backup already exists: $backup_db" >&2
  echo "Wait a minute, or rename the existing backup, then try again." >&2
  exit 1
fi

cp "$source_db" "$backup_db"
echo "Created $backup_db"

# Newest first by modification time. The (N) qualifier makes an empty match
# expand to nothing instead of an error; (om) sorts newest first.
# Note: (Om) would sort oldest first, which is the opposite of what we want.
backups=(data/keel-backup-*.db(Nom))

if (( ${#backups} > 3 )); then
  for old_backup in "${backups[@]:3}"; do
    # Belt and braces: never delete the backup this run just created.
    if [[ "$old_backup" == "$backup_db" ]]; then
      continue
    fi
    rm "$old_backup"
    echo "Deleted old backup $old_backup"
  done
fi

kept=${#backups}
if (( kept > 3 )); then
  kept=3
fi
echo "Kept $kept backup(s) in data/"
