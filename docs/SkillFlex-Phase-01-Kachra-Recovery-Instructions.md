# Preserve and restore the kachra backup

Download **SkillFlex-Phase-01-Kachra-Backup.tar.gz.gpg** and its **.sha256** manifest to an owner-controlled encrypted drive or private backup vault outside the Codex workspace. Download the separate **SkillFlex-Phase-01-Kachra-Backup-Recovery-Key.txt** file directly to a password manager or other separate protected vault. Keep the key out of the backup directory, Git, chat and shared drives. Remove any loose key download after confirming the vault copy. Verify on the durable copy while this workspace is still available.

## Verify and unpack locally

The backup contains existing application data. Work on an encrypted disk or a private temporary filesystem, and keep extracted files out of synchronized folders, logs and Git. The following commands assume a trusted local Linux shell with GnuPG and GNU utilities. Set `BACKUP_DIR` and `KEY_FILE` to your private local paths. Export the key from the vault only when needed and restrict file access.

```sh
set -eu
umask 077
cd "$BACKUP_DIR"
sha256sum -c SkillFlex-Phase-01-Kachra-Backup.sha256
WORK=$(mktemp -d)
gpg --batch --pinentry-mode loopback --no-symkey-cache \
  --passphrase-file "$KEY_FILE" --output "$WORK/archive.tar.gz" \
  --decrypt SkillFlex-Phase-01-Kachra-Backup.tar.gz.gpg
tar -xzf "$WORK/archive.tar.gz" -C "$WORK"
(cd "$WORK" && sha256sum -c CONTENTS.sha256)
```

## Rehearse on an independent PostgreSQL 17 instance

Use an empty local container or equivalent isolated instance. Keep the network disabled and expose no ports. The SQL recreates existing broad application privileges for fidelity and must stay on an isolated system. The first SQL file creates stand-in cluster roles. Use a fresh cluster, regardless of whether the target database exists. The commands below use Docker and a trusted PostgreSQL 17 image already installed locally.

```sh
CONTAINER=kachra-recovery-local
docker run -d --name "$CONTAINER" --network none \
  --tmpfs /var/lib/postgresql/data:rw,nosuid,nodev,size=384m \
  -e POSTGRES_HOST_AUTH_METHOD=trust postgres:17 \
  -c listen_addresses= -c wal_level=logical
docker exec "$CONTAINER" pg_isready -h /var/run/postgresql
docker exec -i "$CONTAINER" psql -X -v ON_ERROR_STOP=1 -U postgres -d postgres \
  < "$WORK/01-local-roles.sql"
docker exec "$CONTAINER" createdb -U postgres recovery
docker exec -i "$CONTAINER" psql -X --single-transaction -v ON_ERROR_STOP=1 -U postgres -d recovery \
  < "$WORK/02-public-restore.sql"
docker exec -i "$CONTAINER" psql -qXAt -v ON_ERROR_STOP=1 -U postgres -d recovery \
  < "$WORK/compare-with-path.sql" > "$WORK/restored.json"
docker exec -i "$CONTAINER" psql -qXAt -v ON_ERROR_STOP=1 -U postgres -d recovery \
  < "$WORK/compare-grants.sql" > "$WORK/restored-grants.json"
python3 "$WORK/verify_recovery.py" "$WORK" "$WORK/restored.json" "$WORK/restored-grants.json"
```

Start the role/bootstrap commands only after the instance is ready. If the initialization server is still starting, recheck readiness before continuing. The verifier expects 6 listings, 10 orders, 0 profiles and 0 order events, plus exact catalog and privilege equality. Keep the generated JSON outputs private. After verification remove only the named temporary recovery container and the private working directory. Return the exported key to the password manager and remove its loose local copy.

This procedure proves recovery of the old application tables and their database configuration. The empty Auth table and managed role stand-ins allow independent PostgreSQL verification. A hosted Supabase recovery must use the real managed schemas, preflight their compatibility and review application access rather than running these local bootstrap files there. A full provider restore requires separately captured control-plane settings and an explicitly approved procedure.

[Backup report](SkillFlex-Phase-01-Kachra-Backup-Report.md)
